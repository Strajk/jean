//! User-scheduled delayed / repeating sends into an existing session.
//!
//! Distinct from:
//! - project crons (`.agents/crons.yaml` spawn a **new** session)
//! - `wakeup.rs` (Claude `ScheduleWakeup` tool: one per session, 1h max, last-wins)
//! - the in-turn message queue (send as soon as the current turn finishes)
//!
//! Skip-if-busy is intentional: the user asked that a scheduled send that
//! cannot run (session currently working) is consumed and **not** queued.

use std::collections::{BTreeMap, HashSet};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use chrono::{Duration, Local, TimeZone};
use once_cell::sync::Lazy;
use serde::Serialize;
use tauri::AppHandle;

use super::storage;
use super::types::{SessionScheduleRepeat, SessionScheduledMessage};
use crate::http_server::EmitExt;

const MAX_ADVANCE_HOPS: u32 = 10_000;

/// Entry stored in the in-memory scheduler map.
#[derive(Debug, Clone)]
struct ScheduleEntry {
    session_id: String,
    worktree_id: String,
    item: SessionScheduledMessage,
}

type ScheduleMap = BTreeMap<u64, Vec<ScheduleEntry>>;

static SCHEDULER: Lazy<Mutex<ScheduleMap>> = Lazy::new(|| Mutex::new(BTreeMap::new()));
static FIRE_LOCK: Lazy<Mutex<()>> = Lazy::new(|| Mutex::new(()));

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

/// What to do with a due item after inspecting session state.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FireAction {
    SendRemove,
    SendAdvance {
        next_fire_at_unix: u64,
    },
    SkipBusyRemove,
    SkipBusyAdvance {
        next_fire_at_unix: u64,
    },
    /// Archived (session or worktree): leave the item, do not consume.
    Hold,
    /// Session gone: drop from memory (and metadata if it still exists).
    Drop,
}

/// Payload broadcast when the scheduled-message list for a session changes.
#[derive(Debug, Clone, Serialize)]
pub struct ScheduledMessageChangedEvent {
    pub session_id: String,
    pub worktree_id: String,
    pub reason: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub item: Option<SessionScheduledMessage>,
}

pub fn advance_fire_at(from_unix: u64, repeat: &SessionScheduleRepeat) -> u64 {
    match repeat {
        SessionScheduleRepeat::Hours { n } => {
            from_unix.saturating_add(u64::from((*n).max(1)).saturating_mul(3600))
        }
        SessionScheduleRepeat::Days { n } => add_local_days(from_unix, u64::from((*n).max(1))),
        SessionScheduleRepeat::Weeks { n } => {
            add_local_days(from_unix, u64::from((*n).max(1)).saturating_mul(7))
        }
    }
}

/// Advance `from_unix` by one interval until the result is strictly after `now`.
/// Used after a fire (including catch-up) so a daily that missed 3 days sends
/// once and then continues from the next future slot, not 3 stacked turns.
pub fn next_future_fire(from_unix: u64, repeat: &SessionScheduleRepeat, now: u64) -> u64 {
    let mut t = advance_fire_at(from_unix, repeat);
    let mut hops = 0u32;
    while t <= now && hops < MAX_ADVANCE_HOPS {
        t = advance_fire_at(t, repeat);
        hops += 1;
    }
    t
}

fn add_local_days(unix: u64, days: u64) -> u64 {
    let utc = chrono::DateTime::from_timestamp(unix as i64, 0)
        .unwrap_or_else(|| chrono::DateTime::from_timestamp(0, 0).unwrap());
    let local = utc.with_timezone(&Local);
    let naive = local.naive_local() + Duration::days(days as i64);
    Local
        .from_local_datetime(&naive)
        .earliest()
        .map(|dt| dt.timestamp().max(0) as u64)
        .unwrap_or_else(|| unix.saturating_add(days.saturating_mul(86400)))
}

pub fn evaluate_fire(
    session_exists: bool,
    archived: bool,
    worktree_archived: bool,
    busy: bool,
    item: &SessionScheduledMessage,
    now: u64,
) -> FireAction {
    if !session_exists {
        return FireAction::Drop;
    }
    if archived || worktree_archived {
        return FireAction::Hold;
    }
    let next = item
        .repeat
        .as_ref()
        .map(|repeat| next_future_fire(item.next_fire_at_unix, repeat, now));
    if busy {
        return match next {
            Some(next_fire_at_unix) => FireAction::SkipBusyAdvance { next_fire_at_unix },
            None => FireAction::SkipBusyRemove,
        };
    }
    match next {
        Some(next_fire_at_unix) => FireAction::SendAdvance { next_fire_at_unix },
        None => FireAction::SendRemove,
    }
}

fn normalize_repeat(
    repeat: Option<SessionScheduleRepeat>,
) -> Result<Option<SessionScheduleRepeat>, String> {
    let Some(repeat) = repeat else {
        return Ok(None);
    };
    let n = match &repeat {
        SessionScheduleRepeat::Hours { n }
        | SessionScheduleRepeat::Days { n }
        | SessionScheduleRepeat::Weeks { n } => *n,
    };
    if n == 0 {
        return Err("Repeat interval must be at least 1".to_string());
    }
    Ok(Some(repeat))
}

fn remove_entry(map: &mut ScheduleMap, session_id: &str, item_id: &str) {
    let mut empty_keys: Vec<u64> = Vec::new();
    for (key, list) in map.iter_mut() {
        list.retain(|e| !(e.session_id == session_id && e.item.id == item_id));
        if list.is_empty() {
            empty_keys.push(*key);
        }
    }
    for key in empty_keys {
        map.remove(&key);
    }
}

fn remove_session_entries(map: &mut ScheduleMap, session_id: &str) {
    let mut empty_keys: Vec<u64> = Vec::new();
    for (key, list) in map.iter_mut() {
        list.retain(|e| e.session_id != session_id);
        if list.is_empty() {
            empty_keys.push(*key);
        }
    }
    for key in empty_keys {
        map.remove(&key);
    }
}

fn insert_entry(map: &mut ScheduleMap, entry: ScheduleEntry) {
    map.entry(entry.item.next_fire_at_unix)
        .or_default()
        .push(entry);
}

/// Drop in-memory entries for a session (delete / tests). Metadata is the
/// caller's problem — usually the session dir is going away.
pub fn forget_session(session_id: &str) {
    let mut map = SCHEDULER.lock().unwrap();
    remove_session_entries(&mut map, session_id);
}

fn emit_changed(
    app: &AppHandle,
    session_id: &str,
    worktree_id: &str,
    reason: &str,
    item: Option<SessionScheduledMessage>,
) {
    let _ = app.emit_all(
        "chat:scheduled_message_changed",
        &ScheduledMessageChangedEvent {
            session_id: session_id.to_string(),
            worktree_id: worktree_id.to_string(),
            reason: reason.to_string(),
            item,
        },
    );
}

fn persist_items<F>(app: &AppHandle, session_id: &str, f: F) -> Result<(), String>
where
    F: FnOnce(&mut Vec<SessionScheduledMessage>),
{
    storage::with_existing_metadata_mut(app, session_id, |m| {
        f(&mut m.scheduled_messages);
    })?;
    Ok(())
}

fn worktree_is_archived(app: &AppHandle, worktree_id: &str) -> bool {
    crate::projects::storage::load_projects_data(app)
        .ok()
        .and_then(|data| data.find_worktree(worktree_id).and_then(|w| w.archived_at))
        .is_some()
}

fn resolve_worktree_path(app: &AppHandle, worktree_id: &str) -> Option<String> {
    crate::projects::storage::load_projects_data(app)
        .ok()
        .and_then(|data| data.find_worktree(worktree_id).map(|w| w.path.clone()))
}

fn session_is_busy(session_id: &str, queued_messages_empty: bool) -> bool {
    super::registry::is_session_actively_managed(session_id) || !queued_messages_empty
}

/// Schedule a delayed / repeating send into an existing session.
pub fn schedule_session_message(
    app: &AppHandle,
    session_id: String,
    worktree_id: String,
    prompt: String,
    fire_at_unix: u64,
    repeat: Option<SessionScheduleRepeat>,
) -> Result<SessionScheduledMessage, String> {
    let prompt = prompt.trim().to_string();
    if prompt.is_empty() {
        return Err("Message cannot be empty".to_string());
    }
    let now = now_unix();
    if fire_at_unix < now.saturating_sub(5) {
        return Err("Scheduled time must be in the future".to_string());
    }
    let repeat = normalize_repeat(repeat)?;

    let metadata = storage::load_metadata(app, &session_id)?
        .ok_or_else(|| format!("Session not found: {session_id}"))?;
    if metadata.archived_at.is_some() {
        return Err("Cannot schedule a message on an archived session".to_string());
    }
    if worktree_is_archived(app, &worktree_id) {
        return Err("Cannot schedule a message on an archived worktree".to_string());
    }

    let item = SessionScheduledMessage {
        id: uuid::Uuid::new_v4().to_string(),
        prompt,
        created_at_unix: now,
        next_fire_at_unix: fire_at_unix.max(now),
        repeat,
    };

    persist_items(app, &session_id, |items| {
        items.push(item.clone());
    })?;

    {
        let mut map = SCHEDULER.lock().unwrap();
        insert_entry(
            &mut map,
            ScheduleEntry {
                session_id: session_id.clone(),
                worktree_id: worktree_id.clone(),
                item: item.clone(),
            },
        );
    }

    emit_changed(
        app,
        &session_id,
        &worktree_id,
        "scheduled",
        Some(item.clone()),
    );
    Ok(item)
}

pub fn list_session_scheduled_messages(
    app: &AppHandle,
    session_id: &str,
) -> Result<Vec<SessionScheduledMessage>, String> {
    Ok(storage::load_metadata(app, session_id)?
        .map(|m| {
            let mut items = m.scheduled_messages;
            items.sort_by_key(|i| i.next_fire_at_unix);
            items
        })
        .unwrap_or_default())
}

pub fn cancel_session_scheduled_message(
    app: &AppHandle,
    session_id: &str,
    item_id: &str,
) -> Result<bool, String> {
    let mut removed: Option<SessionScheduledMessage> = None;
    let worktree_id = storage::load_metadata(app, session_id)?
        .map(|m| m.worktree_id)
        .unwrap_or_default();

    persist_items(app, session_id, |items| {
        if let Some(idx) = items.iter().position(|i| i.id == item_id) {
            removed = Some(items.remove(idx));
        }
    })?;

    {
        let mut map = SCHEDULER.lock().unwrap();
        remove_entry(&mut map, session_id, item_id);
    }

    if removed.is_some() {
        emit_changed(app, session_id, &worktree_id, "cancelled", removed);
        Ok(true)
    } else {
        Ok(false)
    }
}

pub async fn schedule_session_message_cmd(
    app: AppHandle,
    session_id: String,
    worktree_id: String,
    prompt: String,
    fire_at_unix: u64,
    repeat: Option<SessionScheduleRepeat>,
) -> Result<SessionScheduledMessage, String> {
    schedule_session_message(&app, session_id, worktree_id, prompt, fire_at_unix, repeat)
}

pub async fn list_session_scheduled_messages_cmd(
    app: AppHandle,
    session_id: String,
) -> Result<Vec<SessionScheduledMessage>, String> {
    list_session_scheduled_messages(&app, &session_id)
}

pub async fn cancel_session_scheduled_message_cmd(
    app: AppHandle,
    session_id: String,
    item_id: String,
) -> Result<bool, String> {
    cancel_session_scheduled_message(&app, &session_id, &item_id)
}

/// Load every persisted scheduled message and repopulate the in-memory map.
pub fn load_all_from_disk(app: &AppHandle) -> Result<usize, String> {
    let data_dir = storage::get_data_dir(app)?;
    let read_dir = match std::fs::read_dir(&data_dir) {
        Ok(d) => d,
        Err(_) => return Ok(0),
    };

    let mut loaded = 0usize;
    let mut map = SCHEDULER.lock().unwrap();
    map.clear();

    for entry in read_dir.flatten() {
        if !entry.path().is_dir() {
            continue;
        }
        let session_id = match entry.file_name().to_str() {
            Some(s) => s.to_string(),
            None => continue,
        };
        let metadata = match storage::load_metadata(app, &session_id) {
            Ok(Some(m)) => m,
            _ => continue,
        };
        for item in metadata.scheduled_messages {
            insert_entry(
                &mut map,
                ScheduleEntry {
                    session_id: metadata.id.clone(),
                    worktree_id: metadata.worktree_id.clone(),
                    item,
                },
            );
            loaded += 1;
        }
    }

    log::info!("session_schedule::load_all_from_disk: loaded {loaded} scheduled message(s)");
    Ok(loaded)
}

/// Drain due items and send / skip / hold according to session state.
/// Sync: send is spawned, so we never hold FIRE_LOCK across an await.
pub fn fire_due(app: &AppHandle) {
    let Ok(_guard) = FIRE_LOCK.try_lock() else {
        return;
    };
    let now = now_unix();
    let due: Vec<ScheduleEntry> = {
        let map = SCHEDULER.lock().unwrap();
        map.range(..=now)
            .flat_map(|(_, list)| list.iter().cloned())
            .collect()
    };
    if due.is_empty() {
        return;
    }

    let mut sending_this_tick: HashSet<String> = HashSet::new();

    for entry in due {
        let busy_this_tick = sending_this_tick.contains(&entry.session_id);
        let action = inspect(app, &entry, now, busy_this_tick);
        if matches!(
            action,
            FireAction::SendRemove | FireAction::SendAdvance { .. }
        ) {
            sending_this_tick.insert(entry.session_id.clone());
        }
        apply_action(app, entry, action);
    }
}

fn inspect(app: &AppHandle, entry: &ScheduleEntry, now: u64, busy_this_tick: bool) -> FireAction {
    let metadata = match storage::load_metadata(app, &entry.session_id) {
        Ok(Some(m)) => m,
        Ok(None) => return FireAction::Drop,
        Err(e) => {
            log::warn!(
                "session_schedule: failed to load metadata for {}: {e}",
                entry.session_id
            );
            return FireAction::Hold;
        }
    };
    let exists = metadata
        .scheduled_messages
        .iter()
        .any(|i| i.id == entry.item.id);
    if !exists {
        return FireAction::Drop;
    }
    let busy =
        busy_this_tick || session_is_busy(&entry.session_id, metadata.queued_messages.is_empty());
    evaluate_fire(
        true,
        metadata.archived_at.is_some(),
        worktree_is_archived(app, &entry.worktree_id),
        busy,
        &entry.item,
        now,
    )
}

fn apply_action(app: &AppHandle, entry: ScheduleEntry, action: FireAction) {
    match action {
        FireAction::Hold => {}
        FireAction::Drop => {
            let mut map = SCHEDULER.lock().unwrap();
            remove_entry(&mut map, &entry.session_id, &entry.item.id);
        }
        FireAction::SendRemove | FireAction::SkipBusyRemove => {
            let _ = persist_items(app, &entry.session_id, |items| {
                items.retain(|i| i.id != entry.item.id);
            });
            {
                let mut map = SCHEDULER.lock().unwrap();
                remove_entry(&mut map, &entry.session_id, &entry.item.id);
            }
            let reason = if matches!(action, FireAction::SendRemove) {
                "fired"
            } else {
                "skipped_busy"
            };
            emit_changed(
                app,
                &entry.session_id,
                &entry.worktree_id,
                reason,
                Some(entry.item.clone()),
            );
            if matches!(action, FireAction::SendRemove) {
                spawn_send(app, &entry);
            }
        }
        FireAction::SendAdvance { next_fire_at_unix }
        | FireAction::SkipBusyAdvance { next_fire_at_unix } => {
            let mut updated = entry.item.clone();
            updated.next_fire_at_unix = next_fire_at_unix;
            let _ = persist_items(app, &entry.session_id, |items| {
                if let Some(existing) = items.iter_mut().find(|i| i.id == entry.item.id) {
                    existing.next_fire_at_unix = next_fire_at_unix;
                }
            });
            {
                let mut map = SCHEDULER.lock().unwrap();
                remove_entry(&mut map, &entry.session_id, &entry.item.id);
                insert_entry(
                    &mut map,
                    ScheduleEntry {
                        session_id: entry.session_id.clone(),
                        worktree_id: entry.worktree_id.clone(),
                        item: updated.clone(),
                    },
                );
            }
            let is_send = matches!(action, FireAction::SendAdvance { .. });
            let reason = if is_send { "fired" } else { "skipped_busy" };
            emit_changed(
                app,
                &entry.session_id,
                &entry.worktree_id,
                reason,
                Some(updated),
            );
            if is_send {
                spawn_send(app, &entry);
            }
        }
    }
}

fn spawn_send(app: &AppHandle, entry: &ScheduleEntry) {
    let Some(worktree_path) = resolve_worktree_path(app, &entry.worktree_id) else {
        log::warn!(
            "session_schedule: cannot resolve worktree {} for scheduled send",
            entry.worktree_id
        );
        return;
    };
    let app = app.clone();
    let session_id = entry.session_id.clone();
    let worktree_id = entry.worktree_id.clone();
    let prompt = entry.item.prompt.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = super::commands::send_chat_message(
            app,
            session_id.clone(),
            worktree_id,
            worktree_path,
            prompt,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            // include_recap: None keeps upstream's default (recap on) for
            // scheduled sends.
            None,
        )
        .await
        {
            log::warn!("session_schedule: send failed for session={session_id}: {e}");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(next: u64, repeat: Option<SessionScheduleRepeat>) -> SessionScheduledMessage {
        SessionScheduledMessage {
            id: "i1".into(),
            prompt: "check usage stats".into(),
            created_at_unix: 0,
            next_fire_at_unix: next,
            repeat,
        }
    }

    #[test]
    fn hours_advance() {
        let repeat = SessionScheduleRepeat::Hours { n: 4 };
        assert_eq!(advance_fire_at(1_000, &repeat), 1_000 + 4 * 3600);
    }

    #[test]
    fn catch_up_collapses_missed_dailies() {
        let repeat = SessionScheduleRepeat::Days { n: 1 };
        let monday_noon = 1_700_000_000;
        let thursday_afternoon = monday_noon + 3 * 86400 + 3 * 3600;
        let next = next_future_fire(monday_noon, &repeat, thursday_afternoon);
        assert!(next > thursday_afternoon);
        assert!(next - monday_noon >= 4 * 86400);
        assert!((next - monday_noon) % 86400 <= 3600);
    }

    #[test]
    fn one_shot_idle_sends_and_removes() {
        assert_eq!(
            evaluate_fire(true, false, false, false, &item(100, None), 100),
            FireAction::SendRemove
        );
    }

    #[test]
    fn one_shot_busy_skips_without_queueing() {
        assert_eq!(
            evaluate_fire(true, false, false, true, &item(100, None), 100),
            FireAction::SkipBusyRemove
        );
    }

    #[test]
    fn repeat_busy_skips_and_advances() {
        let repeat = SessionScheduleRepeat::Hours { n: 1 };
        match evaluate_fire(
            true,
            false,
            false,
            true,
            &item(100, Some(repeat.clone())),
            100,
        ) {
            FireAction::SkipBusyAdvance { next_fire_at_unix } => {
                assert_eq!(next_fire_at_unix, 100 + 3600);
            }
            other => panic!("expected SkipBusyAdvance, got {other:?}"),
        }
    }

    #[test]
    fn archived_holds_without_consuming() {
        assert_eq!(
            evaluate_fire(true, true, false, false, &item(100, None), 200),
            FireAction::Hold
        );
        assert_eq!(
            evaluate_fire(true, false, true, false, &item(100, None), 200),
            FireAction::Hold
        );
    }

    #[test]
    fn missing_session_drops() {
        assert_eq!(
            evaluate_fire(false, false, false, false, &item(100, None), 100),
            FireAction::Drop
        );
    }

    #[test]
    fn repeat_serde_unit_tag() {
        let raw = serde_json::to_value(SessionScheduleRepeat::Days { n: 1 }).unwrap();
        assert_eq!(raw["unit"], "days");
        assert_eq!(raw["n"], 1);
        let back: SessionScheduleRepeat = serde_json::from_value(raw).unwrap();
        assert_eq!(back, SessionScheduleRepeat::Days { n: 1 });
    }

    #[test]
    fn map_remove_one_of_two() {
        let mut map: ScheduleMap = BTreeMap::new();
        insert_entry(
            &mut map,
            ScheduleEntry {
                session_id: "s1".into(),
                worktree_id: "w1".into(),
                item: item(100, None),
            },
        );
        let mut other = item(100, None);
        other.id = "i2".into();
        insert_entry(
            &mut map,
            ScheduleEntry {
                session_id: "s1".into(),
                worktree_id: "w1".into(),
                item: other,
            },
        );
        remove_entry(&mut map, "s1", "i1");
        assert_eq!(map.get(&100).unwrap().len(), 1);
        assert_eq!(map.get(&100).unwrap()[0].item.id, "i2");
        forget_session("s1");
        // forget_session uses the global map, not this local one
        remove_session_entries(&mut map, "s1");
        assert!(map.is_empty());
    }
}

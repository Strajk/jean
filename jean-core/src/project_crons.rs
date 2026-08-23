use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use chrono::{Datelike, Local, Timelike};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::http_server::EmitExt;
use crate::projects::types::Project;

const PROJECT_CRON_POLL_SECONDS: u64 = 30;
const DEFAULT_CATCH_UP_DAYS: u32 = 3;
const MAX_CATCH_UP_OCCURRENCES_IN_PROMPT: usize = 20;

static LEDGER_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn ledger_lock() -> &'static Mutex<()> {
    LEDGER_LOCK.get_or_init(|| Mutex::new(()))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ProjectCronConfig {
    /// Five-field cron expression: minute hour day-of-month month day-of-week.
    /// A sixth leading seconds field is tolerated for Magi/node-cron parity.
    pub schedule: String,
    pub prompt: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub backend: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub execution_mode: Option<String>,
    /// POC catch-up switch: when true, missed scheduled minutes in the last
    /// `catch_up_days` are collapsed into one session and marked as attempted.
    #[serde(default)]
    pub catch_up: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub catch_up_days: Option<u32>,
    #[serde(default)]
    pub disabled: bool,
    /// `enabled: false` is an alias for `disabled: true`. The repo's other agent
    /// tooling (`.agents/crons.yaml`) uses `enabled` to toggle entries, so we
    /// accept it for parity. Absent means "run" (the negative of `disabled`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enabled: Option<bool>,
}

impl ProjectCronConfig {
    /// An entry is skipped when explicitly `disabled: true` or `enabled: false`.
    fn is_disabled(&self) -> bool {
        self.disabled || self.enabled == Some(false)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
enum ProjectCronFile {
    Direct(BTreeMap<String, ProjectCronConfig>),
    Wrapped {
        crons: BTreeMap<String, ProjectCronConfig>,
    },
}

impl ProjectCronFile {
    fn into_crons(self) -> BTreeMap<String, ProjectCronConfig> {
        match self {
            ProjectCronFile::Direct(crons) => crons,
            ProjectCronFile::Wrapped { crons } => crons,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct ProjectCronLedger {
    /// occurrence_key(project_id, cron_id, scheduled_local_minute) -> fired_at_unix
    #[serde(default)]
    fired: BTreeMap<String, u64>,
}

#[derive(Debug, Clone)]
struct DueProjectCron {
    project: Project,
    cron_id: String,
    cron: ProjectCronConfig,
    scheduled_minutes: Vec<String>,
    omitted_occurrence_count: usize,
}

/// Location of a named project cron entry, for jumping from a session back to
/// `.agents/crons.yaml` (or `.yml`) at the defining key.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectCronDefinition {
    /// Absolute path to the cron file.
    pub path: String,
    /// Project-relative path (`".agents/crons.yaml"`).
    pub relative_path: String,
    /// 1-based line of the cron id key, when it can still be found.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
    /// Cron id that was looked up, if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cron_id: Option<String>,
}

/// Start the intentionally lightweight project cron POC.
///
/// The user explicitly preferred proving whether repo-defined schedules feel
/// useful over designing a perfect scheduler, so this only runs while Jean is
/// open and simply re-reads `.agents/crons.yaml`/`.yml` on every poll.
pub fn start_project_cron_scheduler(app: AppHandle) {
    let backfill_app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        match crate::chat::storage::backfill_all_session_cron_ids(&backfill_app) {
            Ok(0) => {}
            Ok(count) => log::info!("Backfilled cron_id on {count} session(s)"),
            Err(err) => log::warn!("Failed to backfill session cron_id values: {err}"),
        }
    });
    tauri::async_runtime::spawn(async move {
        log::info!("Project cron scheduler POC started");
        loop {
            run_project_cron_scan(&app).await;
            tokio::time::sleep(Duration::from_secs(PROJECT_CRON_POLL_SECONDS)).await;
        }
    });
}

async fn run_project_cron_scan(app: &AppHandle) {
    let due = match collect_due_project_crons(app) {
        Ok(due) => due,
        Err(err) => {
            log::warn!("Project cron scan failed: {err}");
            return;
        }
    };

    for due_cron in due {
        let app_clone = app.clone();
        tauri::async_runtime::spawn(async move {
            if let Err(err) = trigger_project_cron(&app_clone, due_cron).await {
                log::warn!("Project cron trigger failed: {err}");
            }
        });
    }
}

fn collect_due_project_crons(app: &AppHandle) -> Result<Vec<DueProjectCron>, String> {
    let _ledger_guard = ledger_lock().lock().expect("project cron ledger mutex");
    let data = crate::projects::storage::load_projects_data(app)?;
    let now = Local::now();
    let fired_at = now_unix_secs();
    let mut ledger = load_project_cron_ledger(app)?;
    let mut ledger_changed = false;
    let mut due = Vec::new();

    for project in data
        .projects
        .into_iter()
        .filter(|project| !project.is_folder)
    {
        let crons = match read_project_crons(&project.path) {
            Ok(crons) => crons,
            Err(err) => {
                log::warn!(
                    "Failed to read project crons for {} ({}): {err}",
                    project.name,
                    project.path
                );
                continue;
            }
        };

        for (cron_id, cron) in crons {
            if cron.is_disabled() {
                continue;
            }
            if cron.prompt.trim().is_empty() {
                log::warn!(
                    "Skipping project cron {}/{}: prompt is empty",
                    project.name,
                    cron_id
                );
                continue;
            }

            let scheduled_minutes = scheduled_minute_keys(&cron, &now)?;
            let missing_minutes: Vec<String> = scheduled_minutes
                .into_iter()
                .filter(|minute| {
                    !ledger
                        .fired
                        .contains_key(&occurrence_key(&project.id, &cron_id, minute))
                })
                .collect();
            if missing_minutes.is_empty() {
                continue;
            }

            // Mark before launching the agent. For this POC, "only once" means
            // one attempted Jean session per scheduled occurrence, even if the
            // backend later fails or Jean is restarted mid-run.
            for minute in &missing_minutes {
                ledger
                    .fired
                    .insert(occurrence_key(&project.id, &cron_id, minute), fired_at);
                ledger_changed = true;
            }

            let omitted_occurrence_count = missing_minutes
                .len()
                .saturating_sub(MAX_CATCH_UP_OCCURRENCES_IN_PROMPT);
            let visible_start = missing_minutes
                .len()
                .saturating_sub(MAX_CATCH_UP_OCCURRENCES_IN_PROMPT);
            due.push(DueProjectCron {
                project: project.clone(),
                cron_id,
                cron,
                scheduled_minutes: missing_minutes[visible_start..].to_vec(),
                omitted_occurrence_count,
            });
        }
    }

    if ledger_changed {
        save_project_cron_ledger(app, &ledger)?;
    }

    Ok(due)
}

async fn trigger_project_cron(app: &AppHandle, due: DueProjectCron) -> Result<(), String> {
    log::info!(
        "Firing project cron {}/{} for {} occurrence(s)",
        due.project.name,
        due.cron_id,
        due.scheduled_minutes.len() + due.omitted_occurrence_count
    );

    let worktree =
        crate::projects::create_base_session(app.clone(), due.project.id.clone()).await?;
    let session_name = due
        .cron
        .title
        .clone()
        .filter(|title| !title.trim().is_empty())
        .unwrap_or_else(|| format!("Cron: {}", due.cron_id));

    let session = crate::chat::create_session(
        app.clone(),
        worktree.id.clone(),
        worktree.path.clone(),
        Some(session_name),
        due.cron.backend.clone(),
        None,
        None,
        None,
        None,
        // native_session_id: added upstream; crons never create native/terminal sessions
        None,
    )
    .await?;

    crate::chat::with_sessions_mut(app, &worktree.path, &worktree.id, |sessions| {
        if let Some(session) = sessions.find_session_mut(&session.id) {
            session.source = Some("cron".to_string());
            session.cron_id = Some(due.cron_id.clone());
            session.session_naming_completed = true;
            if let Some(model) = due.cron.model.clone() {
                session.selected_model = Some(model);
            }
            if let Some(mode) = due.cron.execution_mode.clone() {
                session.selected_execution_mode = Some(mode);
            }
        }
        Ok(())
    })?;

    let _ = app.emit_all(
        "worktrees:changed",
        &serde_json::json!({ "project_id": due.project.id }),
    );

    let execution_mode = due
        .cron
        .execution_mode
        .clone()
        .unwrap_or_else(|| "plan".to_string());
    let definition = resolve_project_cron_definition(&due.project.path, Some(&due.cron_id)).ok();
    let prompt = build_cron_prompt(&due, definition.as_ref());

    crate::chat::send_chat_message(
        app.clone(),
        session.id,
        worktree.id,
        worktree.path,
        prompt,
        due.cron.model,
        Some(execution_mode),
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        due.cron.backend,
        // include_recap: None keeps upstream's default (recap on) for cron runs.
        None,
    )
    .await?;

    Ok(())
}

fn build_cron_prompt(due: &DueProjectCron, definition: Option<&ProjectCronDefinition>) -> String {
    let total = due.scheduled_minutes.len() + due.omitted_occurrence_count;
    let location = match definition {
        Some(def) => match def.line {
            Some(line) => format!(" (defined in `{}:{}`)", def.relative_path, line),
            None => format!(" (defined in `{}`)", def.relative_path),
        },
        None => String::new(),
    };
    let mut header = format!(
        "This prompt was triggered by Jean project cron `{}`{location}.",
        due.cron_id
    );
    if total > 1 {
        header.push_str(&format!(
            "\n\nIt covers {total} scheduled occurrences that had not been attempted yet."
        ));
    }
    if due.omitted_occurrence_count > 0 {
        header.push_str(&format!(
            "\nOnly the latest {} scheduled occurrence(s) are listed below; {} older occurrence(s) were marked as attempted to avoid catch-up spam.",
            due.scheduled_minutes.len(),
            due.omitted_occurrence_count
        ));
    }
    if !due.scheduled_minutes.is_empty() {
        header.push_str("\n\nScheduled local minute(s):");
        for minute in &due.scheduled_minutes {
            header.push_str("\n- ");
            header.push_str(minute);
        }
    }

    format!("{}\n\n{}", header, due.cron.prompt.trim())
}

pub fn read_project_crons(
    project_path: impl AsRef<Path>,
) -> Result<BTreeMap<String, ProjectCronConfig>, String> {
    let Some(path) = project_crons_path(project_path.as_ref()) else {
        return Ok(BTreeMap::new());
    };
    let raw = std::fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
    parse_project_crons_yaml(&raw).map_err(|e| format!("Failed to parse {}: {e}", path.display()))
}

fn parse_project_crons_yaml(raw: &str) -> Result<BTreeMap<String, ProjectCronConfig>, String> {
    let value: serde_yaml::Value = serde_yaml::from_str(raw).map_err(|e| e.to_string())?;
    let parsed: ProjectCronFile =
        serde_yaml::from_value(expand_yaml_merge(value)).map_err(|e| e.to_string())?;
    Ok(parsed.into_crons())
}

/// Expand YAML merge keys (`<<: *anchor`) that serde_yaml 0.9 leaves as a
/// literal `<<` mapping. Aliases are already inlined by the parser.
fn expand_yaml_merge(value: serde_yaml::Value) -> serde_yaml::Value {
    match value {
        serde_yaml::Value::Mapping(map) => expand_yaml_merge_mapping(map),
        serde_yaml::Value::Sequence(seq) => {
            serde_yaml::Value::Sequence(seq.into_iter().map(expand_yaml_merge).collect())
        }
        other => other,
    }
}

fn expand_yaml_merge_mapping(map: serde_yaml::Mapping) -> serde_yaml::Value {
    let mut merged = serde_yaml::Mapping::new();
    let mut rest = serde_yaml::Mapping::new();
    for (key, value) in map {
        if key.as_str() == Some("<<") {
            apply_yaml_merge(&mut merged, expand_yaml_merge(value));
        } else {
            rest.insert(key, expand_yaml_merge(value));
        }
    }
    for (key, value) in rest {
        merged.insert(key, value);
    }
    serde_yaml::Value::Mapping(merged)
}

fn apply_yaml_merge(into: &mut serde_yaml::Mapping, from: serde_yaml::Value) {
    match from {
        serde_yaml::Value::Mapping(map) => {
            for (key, value) in map {
                into.insert(key, value);
            }
        }
        serde_yaml::Value::Sequence(seq) => {
            for item in seq {
                apply_yaml_merge(into, item);
            }
        }
        _ => {}
    }
}

/// Locate `.agents/crons.yaml` / `.yml` and, when `cron_id` is still present,
/// the 1-based line of that mapping key. Live lookup so later edits still land
/// on the current definition rather than a stale line captured at fire time.
pub fn resolve_project_cron_definition(
    project_path: impl AsRef<Path>,
    cron_id: Option<&str>,
) -> Result<ProjectCronDefinition, String> {
    let path = project_crons_path(project_path.as_ref())
        .ok_or_else(|| "This project has no .agents/crons.yaml or crons.yml".to_string())?;
    let raw = std::fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
    let cron_id = cron_id
        .map(str::trim)
        .filter(|id| !id.is_empty())
        .map(str::to_string);
    let line = cron_id
        .as_deref()
        .and_then(|id| find_cron_definition_line(&raw, id));
    Ok(ProjectCronDefinition {
        path: path.to_string_lossy().into_owned(),
        relative_path: cron_relative_path(&path),
        line,
        cron_id,
    })
}

fn cron_relative_path(path: &Path) -> String {
    match path.file_name().and_then(|name| name.to_str()) {
        Some(name) => format!(".agents/{name}"),
        None => path.to_string_lossy().replace('\\', "/"),
    }
}

/// Least-indented YAML mapping key matching `cron_id`. Prompt bodies can
/// mention the same token at a deeper indent; the definition is the shallowest.
fn find_cron_definition_line(raw: &str, cron_id: &str) -> Option<u32> {
    let mut best: Option<(usize, usize)> = None;
    for (idx, line) in raw.lines().enumerate() {
        if yaml_mapping_key(line) != Some(cron_id) {
            continue;
        }
        let indent = line.len().saturating_sub(line.trim_start().len());
        match best {
            None => best = Some((indent, idx)),
            Some((prev_indent, _)) if indent < prev_indent => best = Some((indent, idx)),
            _ => {}
        }
    }
    best.map(|(_, idx)| (idx + 1) as u32)
}

fn yaml_mapping_key(line: &str) -> Option<&str> {
    let trimmed = line.trim();
    if trimmed.is_empty() || trimmed.starts_with('#') {
        return None;
    }

    if let Some(rest) = trimmed.strip_prefix('"') {
        let end = rest.find('"')?;
        let after = rest[end + 1..].trim_start();
        if after.starts_with(':') {
            return Some(&rest[..end]);
        }
        return None;
    }
    if let Some(rest) = trimmed.strip_prefix('\'') {
        let end = rest.find('\'')?;
        let after = rest[end + 1..].trim_start();
        if after.starts_with(':') {
            return Some(&rest[..end]);
        }
        return None;
    }

    let (key, _) = trimmed.split_once(':')?;
    if key.is_empty() || key.chars().any(char::is_whitespace) {
        return None;
    }
    Some(key)
}

fn project_crons_path(project_path: &Path) -> Option<PathBuf> {
    let yaml = project_path.join(".agents").join("crons.yaml");
    if yaml.exists() {
        return Some(yaml);
    }
    let yml = project_path.join(".agents").join("crons.yml");
    if yml.exists() {
        return Some(yml);
    }
    None
}

fn scheduled_minute_keys(
    cron: &ProjectCronConfig,
    now: &chrono::DateTime<Local>,
) -> Result<Vec<String>, String> {
    let mut minutes = Vec::new();
    let catch_up_days = cron.catch_up_days.unwrap_or(DEFAULT_CATCH_UP_DAYS).min(30);
    let start = if cron.catch_up {
        *now - chrono::Duration::days(i64::from(catch_up_days))
    } else {
        *now
    };
    let start = start
        .with_second(0)
        .and_then(|dt| dt.with_nanosecond(0))
        .ok_or_else(|| "Failed to normalize cron catch-up start minute".to_string())?;
    let end = now
        .with_second(0)
        .and_then(|dt| dt.with_nanosecond(0))
        .ok_or_else(|| "Failed to normalize cron catch-up end minute".to_string())?;

    let mut cursor = start;
    while cursor <= end {
        if cron_matches_now(&cron.schedule, &cursor)? {
            minutes.push(local_minute_key(&cursor));
        }
        cursor += chrono::Duration::minutes(1);
    }

    Ok(minutes)
}

pub fn cron_matches_now(schedule: &str, now: &chrono::DateTime<Local>) -> Result<bool, String> {
    let fields = normalize_schedule_fields(schedule)?;
    let minute = parse_cron_field(fields[0], 0, 59, None)?;
    let hour = parse_cron_field(fields[1], 0, 23, None)?;
    let day_of_month = parse_cron_field(fields[2], 1, 31, None)?;
    let month = parse_cron_field(fields[3], 1, 12, Some(month_name_value))?;
    let day_of_week = parse_cron_field(fields[4], 0, 7, Some(day_name_value))?;

    let dow = now.weekday().num_days_from_sunday();
    Ok(minute.contains(&now.minute())
        && hour.contains(&now.hour())
        && day_of_month.contains(&now.day())
        && month.contains(&now.month())
        && (day_of_week.contains(&dow) || (dow == 0 && day_of_week.contains(&7))))
}

fn normalize_schedule_fields(schedule: &str) -> Result<Vec<&str>, String> {
    let parts: Vec<&str> = schedule.split_whitespace().collect();
    match parts.len() {
        5 => Ok(parts),
        6 => {
            let seconds = parse_cron_field(parts[0], 0, 59, None)?;
            if !seconds.contains(&0) {
                return Err(format!(
                    "Unsupported cron seconds field in '{schedule}': use 0 or omit seconds"
                ));
            }
            Ok(parts[1..].to_vec())
        }
        _ => Err(format!(
            "Unsupported cron schedule '{schedule}': expected 5 fields, or 6 with a leading seconds field"
        )),
    }
}

fn parse_cron_field(
    field: &str,
    min: u32,
    max: u32,
    named_value: Option<fn(&str) -> Option<u32>>,
) -> Result<HashSet<u32>, String> {
    let mut values = HashSet::new();
    for part in field.split(',') {
        let part = part.trim();
        if part.is_empty() {
            continue;
        }
        let (base, step) = match part.split_once('/') {
            Some((base, step_raw)) => {
                let step = step_raw
                    .parse::<u32>()
                    .map_err(|_| format!("Invalid cron step '{step_raw}' in '{field}'"))?;
                if step == 0 {
                    return Err(format!("Cron step cannot be 0 in '{field}'"));
                }
                (base, step)
            }
            None => (part, 1),
        };

        let (start, end) = if base == "*" {
            (min, max)
        } else if let Some((start_raw, end_raw)) = base.split_once('-') {
            (
                parse_cron_value(start_raw, min, max, named_value)?,
                parse_cron_value(end_raw, min, max, named_value)?,
            )
        } else {
            let value = parse_cron_value(base, min, max, named_value)?;
            (value, value)
        };

        if start > end {
            return Err(format!("Cron range start is greater than end in '{field}'"));
        }

        let mut value = start;
        while value <= end {
            values.insert(value);
            match value.checked_add(step) {
                Some(next) => value = next,
                None => break,
            }
        }
    }

    if values.is_empty() {
        return Err(format!("Cron field '{field}' produced no values"));
    }
    Ok(values)
}

fn parse_cron_value(
    raw: &str,
    min: u32,
    max: u32,
    named_value: Option<fn(&str) -> Option<u32>>,
) -> Result<u32, String> {
    let normalized = raw.trim().to_ascii_lowercase();
    let value = named_value
        .and_then(|lookup| lookup(&normalized))
        .or_else(|| normalized.parse::<u32>().ok())
        .ok_or_else(|| format!("Invalid cron value '{raw}'"))?;
    if value < min || value > max {
        return Err(format!("Cron value '{raw}' is outside {min}-{max}"));
    }
    Ok(value)
}

fn month_name_value(name: &str) -> Option<u32> {
    match name {
        "jan" => Some(1),
        "feb" => Some(2),
        "mar" => Some(3),
        "apr" => Some(4),
        "may" => Some(5),
        "jun" => Some(6),
        "jul" => Some(7),
        "aug" => Some(8),
        "sep" => Some(9),
        "oct" => Some(10),
        "nov" => Some(11),
        "dec" => Some(12),
        _ => None,
    }
}

fn day_name_value(name: &str) -> Option<u32> {
    match name {
        "sun" => Some(0),
        "mon" => Some(1),
        "tue" => Some(2),
        "wed" => Some(3),
        "thu" => Some(4),
        "fri" => Some(5),
        "sat" => Some(6),
        _ => None,
    }
}

fn local_minute_key(dt: &chrono::DateTime<Local>) -> String {
    dt.format("%Y-%m-%dT%H:%M%:z").to_string()
}

fn occurrence_key(project_id: &str, cron_id: &str, minute: &str) -> String {
    format!("{project_id}:{cron_id}:{minute}")
}

fn now_unix_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0)
}

fn project_cron_ledger_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?
        .join("project-crons-ledger.json"))
}

fn load_project_cron_ledger(app: &AppHandle) -> Result<ProjectCronLedger, String> {
    let path = project_cron_ledger_path(app)?;
    if !path.exists() {
        return Ok(ProjectCronLedger::default());
    }
    let raw = std::fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
    serde_json::from_str(&raw).map_err(|e| format!("Failed to parse {}: {e}", path.display()))
}

fn save_project_cron_ledger(app: &AppHandle, ledger: &ProjectCronLedger) -> Result<(), String> {
    let path = project_cron_ledger_path(app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create {}: {e}", parent.display()))?;
    }
    let raw = serde_json::to_string_pretty(ledger)
        .map_err(|e| format!("Failed to serialize project cron ledger: {e}"))?;
    std::fs::write(&path, raw).map_err(|e| format!("Failed to write {}: {e}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn cron(schedule: &str, catch_up: bool) -> ProjectCronConfig {
        ProjectCronConfig {
            schedule: schedule.to_string(),
            prompt: "Prompt".to_string(),
            title: None,
            backend: None,
            model: None,
            execution_mode: None,
            catch_up,
            catch_up_days: Some(3),
            disabled: false,
            enabled: None,
        }
    }

    #[test]
    fn enabled_false_disables_like_disabled_true() {
        let mut c = cron("0 9 * * *", false);
        assert!(!c.is_disabled());
        c.enabled = Some(false);
        assert!(c.is_disabled());
        c.enabled = Some(true);
        assert!(!c.is_disabled());
        c.enabled = None;
        c.disabled = true;
        assert!(c.is_disabled());
    }

    #[test]
    fn parses_enabled_field() {
        let dir = tempfile::tempdir().unwrap();
        let agents = dir.path().join(".agents");
        std::fs::create_dir_all(&agents).unwrap();
        std::fs::write(
            agents.join("crons.yaml"),
            r#"
off:
  enabled: false
  schedule: "0 9 * * *"
  prompt: "Disabled prompt"
"#,
        )
        .unwrap();
        let crons = read_project_crons(dir.path()).unwrap();
        assert_eq!(crons["off"].enabled, Some(false));
        assert!(crons["off"].is_disabled());
    }

    #[test]
    fn parses_yaml_merge_keys() {
        let dir = tempfile::tempdir().unwrap();
        let agents = dir.path().join(".agents");
        std::fs::create_dir_all(&agents).unwrap();
        std::fs::write(
            agents.join("crons.yaml"),
            r#"
base: &inspo
  schedule: "0 9 * * 1"
  title: "Inspo: grok"
  execution_mode: yolo
  catch_up: true
  catch_up_days: 7
  prompt: "Check grok"
other:
  <<: *inspo
  title: "Inspo: codex"
  prompt: "Check codex"
"#,
        )
        .unwrap();
        let crons = read_project_crons(dir.path()).unwrap();
        assert_eq!(crons["other"].schedule, "0 9 * * 1");
        assert_eq!(crons["other"].title.as_deref(), Some("Inspo: codex"));
        assert_eq!(crons["other"].prompt, "Check codex");
        assert_eq!(crons["other"].execution_mode.as_deref(), Some("yolo"));
        assert!(crons["other"].catch_up);
        assert_eq!(crons["other"].catch_up_days, Some(7));
        assert_eq!(crons["base"].prompt, "Check grok");
    }

    #[test]
    fn repo_crons_yaml_parses_inspo_merges() {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.agents/crons.yaml");
        let raw = std::fs::read_to_string(&path).unwrap();
        let crons = parse_project_crons_yaml(&raw).unwrap();
        assert_eq!(crons["inspo-kimi"].schedule, "0 9 * * 1");
        assert_eq!(crons["inspo-kimi"].title.as_deref(), Some("Inspo: kimi"));
        assert_eq!(crons["inspo-kimi"].prompt, crons["inspo-grok"].prompt);
        assert!(crons["inspo-kimi"].prompt.contains(".strajk/inspo/<name>"));
        assert_eq!(crons["inspo-grok"].execution_mode.as_deref(), Some("yolo"));
    }

    #[test]
    fn matches_standard_weekday_cron() {
        let now = Local.with_ymd_and_hms(2026, 6, 26, 9, 0, 12).unwrap();
        assert!(cron_matches_now("0 9 * * 1-5", &now).unwrap());
        assert!(!cron_matches_now("30 9 * * 1-5", &now).unwrap());
    }

    #[test]
    fn supports_steps_names_and_optional_seconds() {
        let now = Local.with_ymd_and_hms(2026, 6, 26, 9, 10, 0).unwrap();
        assert!(cron_matches_now("0 */5 9 * jun mon-fri", &now).unwrap());
    }

    #[test]
    fn catch_up_collects_missed_scheduled_minutes() {
        let now = Local.with_ymd_and_hms(2026, 6, 26, 9, 30, 0).unwrap();
        let minutes = scheduled_minute_keys(&cron("0 9 * * *", true), &now).unwrap();
        assert_eq!(minutes.len(), 3);
        assert!(minutes[0].starts_with("2026-06-24T09:00"));
        assert!(minutes[1].starts_with("2026-06-25T09:00"));
        assert!(minutes[2].starts_with("2026-06-26T09:00"));
    }

    #[test]
    fn non_catch_up_only_checks_current_minute() {
        let now = Local.with_ymd_and_hms(2026, 6, 26, 9, 30, 0).unwrap();
        assert!(scheduled_minute_keys(&cron("0 9 * * *", false), &now)
            .unwrap()
            .is_empty());
        assert_eq!(
            scheduled_minute_keys(&cron("30 9 * * *", false), &now).unwrap(),
            vec![local_minute_key(&now.with_second(0).unwrap())]
        );
    }

    #[test]
    fn reads_direct_and_wrapped_cron_files() {
        let dir = tempfile::tempdir().unwrap();
        let agents = dir.path().join(".agents");
        std::fs::create_dir_all(&agents).unwrap();
        std::fs::write(
            agents.join("crons.yaml"),
            r#"
daily:
  schedule: "0 9 * * 1-5"
  prompt: "Daily prompt"
  title: "Daily"
"#,
        )
        .unwrap();
        let direct = read_project_crons(dir.path()).unwrap();
        assert_eq!(direct["daily"].prompt, "Daily prompt");

        std::fs::write(
            agents.join("crons.yaml"),
            r#"
crons:
  weekly:
    schedule: "0 10 * * mon"
    prompt: "Weekly prompt"
"#,
        )
        .unwrap();
        let wrapped = read_project_crons(dir.path()).unwrap();
        assert_eq!(wrapped["weekly"].schedule, "0 10 * * mon");
    }

    #[test]
    fn finds_direct_and_wrapped_cron_key_lines() {
        let direct = r#"
daily:
  schedule: "0 9 * * 1-5"
  prompt: "Daily prompt"
"#;
        assert_eq!(find_cron_definition_line(direct, "daily"), Some(2));

        let wrapped = r#"
crons:
  weekly:
    schedule: "0 10 * * mon"
    prompt: "Weekly prompt"
"#;
        assert_eq!(find_cron_definition_line(wrapped, "weekly"), Some(3));
    }

    #[test]
    fn prefers_shallowest_key_over_prompt_body_mentions() {
        let raw = r#"
alpha:
  prompt: |
    beta:
    do not jump here
beta:
  prompt: "real"
"#;
        assert_eq!(find_cron_definition_line(raw, "beta"), Some(6));
    }

    #[test]
    fn finds_quoted_cron_keys() {
        let raw = r#"
"jean-whatsnew":
  schedule: "0 8 * * 1"
  prompt: "What's new"
"#;
        assert_eq!(find_cron_definition_line(raw, "jean-whatsnew"), Some(2));
    }

    #[test]
    fn resolve_returns_file_without_line_when_id_is_missing() {
        let dir = tempfile::tempdir().unwrap();
        let agents = dir.path().join(".agents");
        std::fs::create_dir_all(&agents).unwrap();
        std::fs::write(
            agents.join("crons.yaml"),
            r#"
daily:
  schedule: "0 9 * * *"
  prompt: "Daily"
"#,
        )
        .unwrap();

        let found = resolve_project_cron_definition(dir.path(), Some("daily")).unwrap();
        assert!(found.path.ends_with("crons.yaml"));
        assert_eq!(found.relative_path, ".agents/crons.yaml");
        assert_eq!(found.line, Some(2));
        assert_eq!(found.cron_id.as_deref(), Some("daily"));

        let missing = resolve_project_cron_definition(dir.path(), Some("gone")).unwrap();
        assert_eq!(missing.relative_path, ".agents/crons.yaml");
        assert_eq!(missing.line, None);

        let file_only = resolve_project_cron_definition(dir.path(), None).unwrap();
        assert_eq!(file_only.line, None);
        assert_eq!(file_only.cron_id, None);
    }

    #[test]
    fn prompt_includes_definition_file_and_line() {
        let project: Project = serde_json::from_value(serde_json::json!({
            "id": "p1",
            "name": "Demo",
            "path": "/tmp/demo",
            "default_branch": "main",
            "added_at": 0,
        }))
        .unwrap();
        let due = DueProjectCron {
            project,
            cron_id: "daily".into(),
            cron: cron("0 9 * * *", false),
            scheduled_minutes: vec![],
            omitted_occurrence_count: 0,
        };
        let definition = ProjectCronDefinition {
            path: "/tmp/demo/.agents/crons.yaml".into(),
            relative_path: ".agents/crons.yaml".into(),
            line: Some(12),
            cron_id: Some("daily".into()),
        };
        let prompt = build_cron_prompt(&due, Some(&definition));
        assert!(prompt.contains("Jean project cron `daily` (defined in `.agents/crons.yaml:12`)."));
        assert!(prompt.contains("Prompt"));
    }
}

//! ============================================================================
//! [STRAJK FORK] Scratchpad — per-session and per-project markdown notes
//! ============================================================================
//!
//! Cmd+J toggles a session-scoped scratchpad; Shift+Cmd+J toggles a
//! project-scoped one. Shift+Cmd+Opt+J opens a global browser of every
//! non-empty pad. The scratchpad is a plain markdown editor; selecting
//! text and hitting Cmd+Enter submits the selection as a user message to
//! the current session (handled in the frontend) and removes it from the
//! pad.
//!
//! Storage layout (under app data dir):
//!   scratchpads/session/<safe-session-id>.md
//!   scratchpads/project/<safe-project-id>.md
//!
//! Files are created lazily on first write; reads return empty string when the
//! file does not exist yet so the frontend can mount on an empty state without
//! a round-trip.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use tauri::AppHandle;

const PREVIEW_MAX_CHARS: usize = 280;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ScratchpadInfo {
    pub scope: String,
    pub scope_id: String,
    pub preview: String,
    pub modified_at: i64,
}

/// Allowed scope discriminator. Kept narrow on purpose so a stray frontend
/// value can't redirect writes to an arbitrary subdirectory.
fn validate_scope(scope: &str) -> Result<&'static str, String> {
    match scope {
        "session" => Ok("session"),
        "project" => Ok("project"),
        _ => Err(format!(
            "Invalid scratchpad scope '{scope}': must be 'session' or 'project'"
        )),
    }
}

/// Defensive sanitisation of the id used as a filename. The frontend only
/// ever sends UUID-style ids today, but we still scrub the path so a malicious
/// caller can't traverse out of `scratchpads/<scope>/`.
fn sanitize_id(id: &str) -> Result<String, String> {
    let cleaned: String = id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if cleaned.is_empty() {
        return Err("Invalid scratchpad id".to_string());
    }
    if cleaned.len() > 128 {
        return Err("Scratchpad id too long".to_string());
    }
    Ok(cleaned)
}

fn scratchpad_path(app: &AppHandle, scope: &str, scope_id: &str) -> Result<PathBuf, String> {
    let scope = validate_scope(scope)?;
    let safe_id = sanitize_id(scope_id)?;
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to get app data directory: {e}"))?;
    let dir = app_data_dir.join("scratchpads").join(scope);
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create scratchpad dir: {e}"))?;
    Ok(dir.join(format!("{safe_id}.md")))
}
pub async fn read_scratchpad(
    app: AppHandle,
    scope: String,
    scope_id: String,
) -> Result<String, String> {
    let path = scratchpad_path(&app, &scope, &scope_id)?;
    if !path.exists() {
        return Ok(String::new());
    }
    fs::read_to_string(&path).map_err(|e| format!("Failed to read scratchpad: {e}"))
}
pub async fn write_scratchpad(
    app: AppHandle,
    scope: String,
    scope_id: String,
    content: String,
) -> Result<(), String> {
    // Cap individual scratchpad files at ~1 MiB so a runaway frontend can't
    // fill the disk. 1 MiB of markdown is far beyond any sane note.
    if content.len() > 1_048_576 {
        return Err("Scratchpad content too large (max 1 MiB)".to_string());
    }
    let path = scratchpad_path(&app, &scope, &scope_id)?;
    fs::write(&path, content).map_err(|e| format!("Failed to write scratchpad: {e}"))
}

fn make_preview(contents: &str) -> Option<String> {
    let trimmed = contents.trim();
    if trimmed.is_empty() {
        return None;
    }
    let mut collapsed = String::new();
    let mut prev_ws = false;
    for c in trimmed.chars() {
        if c.is_whitespace() {
            if !prev_ws {
                collapsed.push(' ');
                prev_ws = true;
            }
        } else {
            collapsed.push(c);
            prev_ws = false;
        }
    }
    let mut chars = collapsed.chars();
    let preview: String = chars.by_ref().take(PREVIEW_MAX_CHARS).collect();
    if chars.next().is_some() {
        Some(format!("{preview}…"))
    } else {
        Some(preview)
    }
}

fn file_modified_ms(path: &Path) -> i64 {
    fs::metadata(path)
        .and_then(|meta| meta.modified())
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or(0)
}

fn collect_scratchpads(dir: &Path, scope: &str) -> Result<Vec<ScratchpadInfo>, String> {
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let entries = fs::read_dir(dir).map_err(|e| format!("Failed to read scratchpad dir: {e}"))?;
    let mut items = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("md") {
            continue;
        }
        let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        let Ok(contents) = fs::read_to_string(&path) else {
            continue;
        };
        let Some(preview) = make_preview(&contents) else {
            continue;
        };
        items.push(ScratchpadInfo {
            scope: scope.to_string(),
            scope_id: stem.to_string(),
            preview,
            modified_at: file_modified_ms(&path),
        });
    }
    Ok(items)
}

fn collect_all_scratchpads(root: &Path) -> Result<Vec<ScratchpadInfo>, String> {
    let mut items = collect_scratchpads(&root.join("session"), "session")?;
    items.extend(collect_scratchpads(&root.join("project"), "project")?);
    items.sort_by(|a, b| {
        b.modified_at
            .cmp(&a.modified_at)
            .then_with(|| a.scope.cmp(&b.scope))
            .then_with(|| a.scope_id.cmp(&b.scope_id))
    });
    Ok(items)
}

/// List ids whose scratchpad file contains at least one non-whitespace
/// character. Used to power the "has notes" dot in the sidebar — a file that
/// only contains spaces/newlines counts as empty so the indicator doesn't
/// stick around after the user clears the pad without deleting the file.
pub async fn list_non_empty_scratchpads(
    app: AppHandle,
    scope: String,
) -> Result<Vec<String>, String> {
    let scope = validate_scope(&scope)?;
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to get app data directory: {e}"))?;
    let dir = app_data_dir.join("scratchpads").join(scope);
    Ok(collect_scratchpads(&dir, scope)?
        .into_iter()
        .map(|item| item.scope_id)
        .collect())
}

/// Every non-empty session and project pad, newest first. Powers the global
/// scratchpad browser so notes are findable without opening each session.
pub async fn list_scratchpads(app: AppHandle) -> Result<Vec<ScratchpadInfo>, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to get app data directory: {e}"))?;
    collect_all_scratchpads(&app_data_dir.join("scratchpads"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preview_skips_whitespace_only() {
        assert_eq!(make_preview(""), None);
        assert_eq!(make_preview("  \n\t  "), None);
    }

    #[test]
    fn preview_collapses_whitespace_and_truncates() {
        assert_eq!(
            make_preview("hello\n\n  world").as_deref(),
            Some("hello world")
        );
        let long = "a".repeat(PREVIEW_MAX_CHARS + 20);
        let preview = make_preview(&long).expect("non-empty");
        assert!(preview.ends_with('…'));
        assert_eq!(preview.chars().count(), PREVIEW_MAX_CHARS + 1);
    }

    #[test]
    fn collect_lists_non_empty_markdown_only() {
        let dir = tempfile::tempdir().unwrap();
        let session_dir = dir.path().join("session");
        fs::create_dir_all(&session_dir).unwrap();
        fs::write(session_dir.join("abc.md"), "  notes about auth  ").unwrap();
        fs::write(session_dir.join("empty.md"), "  \n").unwrap();
        fs::write(session_dir.join("skip.txt"), "not markdown").unwrap();

        let items = collect_scratchpads(&session_dir, "session").unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].scope, "session");
        assert_eq!(items[0].scope_id, "abc");
        assert_eq!(items[0].preview, "notes about auth");
        assert!(items[0].modified_at > 0);
    }

    #[test]
    fn collect_all_sorts_newest_first_across_scopes() {
        use std::time::{Duration, SystemTime};

        let root = tempfile::tempdir().unwrap();
        let session_dir = root.path().join("session");
        let project_dir = root.path().join("project");
        fs::create_dir_all(&session_dir).unwrap();
        fs::create_dir_all(&project_dir).unwrap();
        let old_path = session_dir.join("old.md");
        let new_path = project_dir.join("new.md");
        fs::write(&old_path, "older session note").unwrap();
        fs::write(&new_path, "newer project note").unwrap();
        let now = SystemTime::now();
        fs::File::open(&old_path)
            .unwrap()
            .set_modified(now - Duration::from_secs(60))
            .unwrap();
        fs::File::open(&new_path)
            .unwrap()
            .set_modified(now)
            .unwrap();

        let items = collect_all_scratchpads(root.path()).unwrap();
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].scope_id, "new");
        assert_eq!(items[0].scope, "project");
        assert_eq!(items[1].scope_id, "old");
    }
}

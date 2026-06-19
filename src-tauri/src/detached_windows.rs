// [STRAJK FORK] Detached session windows — open a chat session in its own native
// window. This is genuinely Tauri-only (WebviewWindowBuilder / get_webview_window),
// so after the jean-core (Tauri-free runtime) extraction it must live in the Tauri
// shell (src-tauri) and be registered via generate_handler! + DESKTOP_ONLY_COMMANDS
// (transport.ts) — NOT through jean-core's dispatch, which has no window APIs.
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

const DETACHED_SESSION_WINDOW_PREFIX: &str = "detached-session-";
static DETACHED_SESSION_WINDOWS: LazyLock<Mutex<HashMap<String, String>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

// Local copy: jean-core's validate_string_input is private to that crate.
fn validate_string_input(input: &str, max_len: usize, field_name: &str) -> Result<(), String> {
    if input.len() > max_len {
        return Err(format!("{field_name} too long (max {max_len} characters)"));
    }
    Ok(())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DetachedSessionWindowEvent {
    session_id: String,
}

fn remember_detached_session_window(label: &str, session_id: &str) {
    match DETACHED_SESSION_WINDOWS.lock() {
        Ok(mut windows) => {
            windows.insert(label.to_string(), session_id.to_string());
        }
        Err(error) => log::warn!("Failed to track detached session window {label}: {error}"),
    }
}

fn take_detached_session_window_session_id(label: &str) -> Option<String> {
    match DETACHED_SESSION_WINDOWS.lock() {
        Ok(mut windows) => windows.remove(label),
        Err(error) => {
            log::warn!("Failed to untrack detached session window {label}: {error}");
            None
        }
    }
}

fn emit_detached_session_window_event(app: &AppHandle, event: &str, session_id: &str) {
    if let Err(error) = app.emit(
        event,
        DetachedSessionWindowEvent {
            session_id: session_id.to_string(),
        },
    ) {
        log::warn!("Failed to emit {event} for detached session {session_id}: {error}");
    }
}

fn percent_encode_query_value(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len());
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                encoded.push(byte as char);
            }
            _ => encoded.push_str(&format!("%{byte:02X}")),
        }
    }
    encoded
}

fn detached_session_window_label(session_id: &str) -> String {
    let safe_id: String = session_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();
    format!("{DETACHED_SESSION_WINDOW_PREFIX}{safe_id}")
}

fn detached_session_window_url(
    session_id: &str,
    worktree_id: &str,
    worktree_path: &str,
    project_name: Option<&str>,
    session_name: Option<&str>,
) -> String {
    let mut url = format!(
        "index.html?detached=session&sessionId={}&worktreeId={}&worktreePath={}",
        percent_encode_query_value(session_id),
        percent_encode_query_value(worktree_id),
        percent_encode_query_value(worktree_path)
    );
    if let Some(name) = project_name.filter(|name| !name.trim().is_empty()) {
        url.push_str("&projectName=");
        url.push_str(&percent_encode_query_value(name));
    }
    if let Some(name) = session_name.filter(|name| !name.trim().is_empty()) {
        url.push_str("&sessionName=");
        url.push_str(&percent_encode_query_value(name));
    }
    url
}

fn detached_session_window_title(project_name: Option<&str>, session_name: Option<&str>) -> String {
    let mut parts = vec!["Jean"];
    if let Some(name) = project_name.filter(|name| !name.trim().is_empty()) {
        parts.push(name.trim());
    }
    if let Some(name) = session_name.filter(|name| !name.trim().is_empty()) {
        parts.push(name.trim());
    } else {
        parts.push("Detached session");
    }
    parts.join(" · ")
}

#[tauri::command]
pub async fn open_detached_session_window(
    app: AppHandle,
    session_id: String,
    worktree_id: String,
    worktree_path: String,
    project_name: Option<String>,
    session_name: Option<String>,
) -> Result<(), String> {
    validate_string_input(&session_id, 200, "Session ID")?;
    validate_string_input(&worktree_id, 200, "Worktree ID")?;
    validate_string_input(&worktree_path, 4096, "Worktree path")?;
    if let Some(name) = project_name.as_deref() {
        validate_string_input(name, 300, "Project name")?;
    }
    if let Some(name) = session_name.as_deref() {
        validate_string_input(name, 300, "Session name")?;
    }

    let label = detached_session_window_label(&session_id);
    let title = detached_session_window_title(project_name.as_deref(), session_name.as_deref());
    if let Some(window) = app.get_webview_window(&label) {
        window.show().map_err(|e| e.to_string())?;
        window.set_title(&title).map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
        remember_detached_session_window(&label, &session_id);
        emit_detached_session_window_event(&app, "detached-session-window-opened", &session_id);
        return Ok(());
    }

    let url = detached_session_window_url(
        &session_id,
        &worktree_id,
        &worktree_path,
        project_name.as_deref(),
        session_name.as_deref(),
    );

    let window =
        tauri::WebviewWindowBuilder::new(&app, label.clone(), tauri::WebviewUrl::App(url.into()))
            .title(title)
            .inner_size(1100.0, 800.0)
            .min_inner_size(720.0, 500.0)
            .resizable(true)
            .center()
            .build()
            .map_err(|e| format!("Failed to open detached session window: {e}"))?;

    window.set_focus().map_err(|e| e.to_string())?;
    remember_detached_session_window(&label, &session_id);
    emit_detached_session_window_event(&app, "detached-session-window-opened", &session_id);
    Ok(())
}

/// Called from the app's window `Destroyed` event so the frontend can react when a
/// detached session window is closed.
pub fn handle_window_destroyed(app: &AppHandle, label: &str) {
    if label.starts_with(DETACHED_SESSION_WINDOW_PREFIX) {
        if let Some(session_id) = take_detached_session_window_session_id(label) {
            emit_detached_session_window_event(app, "detached-session-window-closed", &session_id);
        }
    }
}

#[cfg(test)]
mod detached_session_window_tests {
    use super::*;

    #[test]
    fn encodes_detached_session_window_url_values() {
        let url = detached_session_window_url(
            "session 1",
            "wt/1",
            "/tmp/My Worktree",
            Some("Jean Desktop"),
            Some("Plan & Build"),
        );

        assert_eq!(
            url,
            "index.html?detached=session&sessionId=session%201&worktreeId=wt%2F1&worktreePath=%2Ftmp%2FMy%20Worktree&projectName=Jean%20Desktop&sessionName=Plan%20%26%20Build"
        );
    }

    #[test]
    fn sanitizes_detached_session_window_label() {
        assert_eq!(
            detached_session_window_label("abc/def gh"),
            "detached-session-abc-def-gh"
        );
    }

    #[test]
    fn builds_structured_detached_session_window_title() {
        assert_eq!(
            detached_session_window_title(Some("Jean Desktop"), Some("Plan & Build")),
            "Jean · Jean Desktop · Plan & Build"
        );
        assert_eq!(
            detached_session_window_title(Some("Jean Desktop"), None),
            "Jean · Jean Desktop · Detached session"
        );
    }
}

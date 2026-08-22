//! [strajk-fork] Deep links (`jean:///` URL scheme) — native URL-scheme half.
//!
//! See `.strajk/customizations/xx-deep-links.md` for intent. Lets external
//! tools (terminal, scripts, other apps) open Jean and either navigate to an
//! existing session or create a new one with an optional prompt. Two commands:
//!
//! - `jean:///show?session=<id>` — open an existing session by Jean session ID
//! - `jean:///add?project=<name>&prompt=<text>` — create a session in a project
//!
//! macOS-only for now: the custom-scheme registration lives in `Info.plist`,
//! and runtime scheme registration isn't possible on macOS, so deep links only
//! work in the bundled/installed app (not `tauri dev`). Windows/Linux would
//! additionally need the single-instance plugin for the already-running case.
//!
//! The session/project resolution half (`resolve_session_location`,
//! `resolve_deep_link_target`) lives in `jean-core` and is reached through the
//! normal `dispatch_command` path; only the native buffer + URL handler are here
//! (they need Tauri window/state APIs).

use tauri::{AppHandle, Emitter, Manager};

/// Buffers `jean:///` deep-link URLs that arrived before the webview mounted its
/// listener (cold start: the deep link is what launched the app). Mirrors
/// `PendingOpenFolders` — the frontend drains this once on mount and also
/// listens for the live `deep-link-received` event. We buffer instead of relying
/// on a fire-and-forget event because the event can be emitted before the
/// listener exists.
#[derive(Default)]
pub struct PendingDeepLinks(pub std::sync::Mutex<Vec<String>>);

/// Drain deep-link URLs received before the frontend was ready. Called once on
/// app mount; live opens use the `deep-link-received` event instead.
#[tauri::command]
pub fn take_pending_deep_links(state: tauri::State<'_, PendingDeepLinks>) -> Vec<String> {
    state
        .0
        .lock()
        .map(|mut guard| std::mem::take(&mut *guard))
        .unwrap_or_default()
}

/// Handle `jean:///` deep-link URLs opened while the app is running or at cold
/// start. Buffers them, focuses the window, and emits `deep-link-received`. Only
/// `jean:` scheme URLs are handled here; `file://` folder drops keep going
/// through `RunEvent::Opened` (which filters to directories), so the deep-link
/// path and the folder-open path never collide on the same URL.
pub fn handle_deep_link_urls(app: &AppHandle, urls: Vec<String>) {
    let jean_urls: Vec<String> = urls
        .into_iter()
        .filter(|u| u.starts_with("jean:"))
        .collect();
    if jean_urls.is_empty() {
        return;
    }

    if let Some(state) = app.try_state::<PendingDeepLinks>() {
        if let Ok(mut guard) = state.0.lock() {
            guard.extend(jean_urls.iter().cloned());
        }
    }

    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }

    let _ = app.emit("deep-link-received", jean_urls);
}

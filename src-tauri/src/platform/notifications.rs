use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, Emitter, Manager, Runtime};

const SESSION_ID_PREFIX: &str = "jean-session:";
static NOTIFICATION_SEQ: AtomicU64 = AtomicU64::new(1);

/// Restore and focus the main window after a notification click.
pub fn restore_main_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Open the session from a notification click, or just restore Jean.
///
/// Emits `deep-link-received` directly. Do not route through
/// `handle_deep_link_urls`: that also buffers into `PendingDeepLinks`, which
/// is only drained once on mount, so every click would replay on the next
/// webview reload. A notification can only exist because the app is already
/// running, so the live listener is the right delivery path.
pub fn activate_from_notification(app: &AppHandle, session_id: Option<&str>) {
    restore_main_window(app);
    let Some(session_id) = session_id.filter(|id| !id.is_empty()) else {
        return;
    };
    if let Some(url) = session_show_deep_link(session_id) {
        let _ = app.emit("deep-link-received", vec![url]);
    } else {
        log::warn!("Ignoring notification click with an unsafe session id");
    }
}

/// `jean:///show?session=<id>` when the id is safe to put in a URL.
pub fn session_show_deep_link(session_id: &str) -> Option<String> {
    is_safe_session_id(session_id).then(|| format!("jean:///show?session={session_id}"))
}

fn is_safe_session_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn notification_identifier(session_id: Option<&str>) -> Option<String> {
    let id = session_id.filter(|id| is_safe_session_id(id))?;
    // Identifier is also a replacement key on macOS. Append a per-delivery
    // nonce so "Needs your input" and "Session finished" for the same session
    // both stay in Notification Center.
    let seq = NOTIFICATION_SEQ.fetch_add(1, Ordering::Relaxed);
    Some(format!("{SESSION_ID_PREFIX}{id}#{seq}"))
}

fn session_id_from_identifier(identifier: &str) -> Option<&str> {
    let rest = identifier.strip_prefix(SESSION_ID_PREFIX)?;
    let id = rest.split_once('#').map(|(id, _)| id).unwrap_or(rest);
    is_safe_session_id(id).then_some(id)
}

pub fn show_notification(
    app: &AppHandle,
    title: String,
    body: Option<String>,
    session_id: Option<String>,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        show_windows_notification(app, title, body, session_id)
    }

    #[cfg(target_os = "macos")]
    {
        macos::show_notification(app, title, body, session_id)
    }

    #[cfg(target_os = "linux")]
    {
        show_linux_notification(app, title, body, session_id)
    }

    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        let _ = (app, title, body, session_id);
        Err("Native notifications are not supported on this platform".to_string())
    }
}

#[cfg(target_os = "windows")]
fn show_windows_notification(
    app: &AppHandle,
    title: String,
    body: Option<String>,
    session_id: Option<String>,
) -> Result<(), String> {
    use tauri_winrt_notification::Toast;

    let executable = tauri::utils::platform::current_exe().map_err(|error| error.to_string())?;
    let directory = executable
        .parent()
        .ok_or_else(|| "Failed to resolve the Jean executable directory".to_string())?;
    let app_id = toast_app_id_for_exe_dir(directory, &app.config().identifier);
    let app = app.clone();
    Toast::new(&app_id)
        .title(&title)
        .text2(body.as_deref().unwrap_or_default())
        .on_activated(move |_| {
            activate_from_notification(&app, session_id.as_deref());
            Ok(())
        })
        .show()
        .map_err(|error| error.to_string())
}

/// Resolve the toast app id for the current executable directory.
///
/// Unbundled `target\\debug` / `target\\release` builds must use PowerShell's
/// AUMID so Windows still delivers toasts; packaged installs use Jean's id.
#[cfg(target_os = "windows")]
pub(crate) fn toast_app_id_for_exe_dir(exe_dir: &std::path::Path, app_identifier: &str) -> String {
    use tauri_winrt_notification::Toast;

    let is_unbundled_build = exe_dir.ends_with("target\\debug")
        || exe_dir.ends_with("target\\release")
        || exe_dir.ends_with("target\\release-fast");
    if is_unbundled_build {
        Toast::POWERSHELL_APP_ID.to_string()
    } else {
        app_identifier.to_string()
    }
}

#[cfg(target_os = "linux")]
fn show_linux_notification(
    app: &AppHandle,
    title: String,
    body: Option<String>,
    session_id: Option<String>,
) -> Result<(), String> {
    let mut notification = notify_rust::Notification::new();
    notification.appname("Jean");
    notification.auto_icon();
    notification.summary(&title);
    if let Some(body) = &body {
        notification.body(body);
    }
    notification.action("default", "Open");
    let handle = notification.show().map_err(|error| error.to_string())?;
    let app = app.clone();
    std::thread::Builder::new()
        .name("jean-notification-click".into())
        .spawn(move || {
            handle.wait_for_action(|action| {
                if action != "__closed" {
                    activate_from_notification(&app, session_id.as_deref());
                }
            });
        })
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[cfg(target_os = "macos")]
#[allow(deprecated)]
mod macos {
    use super::{activate_from_notification, notification_identifier, session_id_from_identifier};
    use objc2::rc::Retained;
    use objc2::runtime::{NSObject, NSObjectProtocol, ProtocolObject};
    use objc2::{define_class, msg_send, AllocAnyThread, ClassType, DefinedClass};
    use objc2_foundation::{
        NSString, NSUserNotification, NSUserNotificationActivationType, NSUserNotificationCenter,
        NSUserNotificationCenterDelegate,
    };
    use std::sync::OnceLock;
    use tauri::AppHandle;

    /// AppKit annotates this as non-null but returns nil for unbundled processes
    /// (`tauri dev`). objc2 panics on a nil non-null return, on the main thread.
    fn default_center() -> Option<Retained<NSUserNotificationCenter>> {
        unsafe {
            msg_send![
                NSUserNotificationCenter::class(),
                defaultUserNotificationCenter
            ]
        }
    }

    struct DelegateIvars {
        app: AppHandle,
    }

    define_class!(
        #[unsafe(super(NSObject))]
        #[name = "JeanNotificationCenterDelegate"]
        #[ivars = DelegateIvars]
        struct JeanNotificationDelegate;

        unsafe impl NSObjectProtocol for JeanNotificationDelegate {}

        unsafe impl NSUserNotificationCenterDelegate for JeanNotificationDelegate {
            #[unsafe(method(userNotificationCenter:didActivateNotification:))]
            fn did_activate(
                &self,
                _center: &NSUserNotificationCenter,
                notification: &NSUserNotification,
            ) {
                match notification.activationType() {
                    NSUserNotificationActivationType::ContentsClicked
                    | NSUserNotificationActivationType::ActionButtonClicked => {
                        let session_id = notification.identifier().and_then(|id| {
                            session_id_from_identifier(&id.to_string()).map(str::to_string)
                        });
                        activate_from_notification(&self.ivars().app, session_id.as_deref());
                    }
                    _ => {}
                }
            }

            #[unsafe(method(userNotificationCenter:shouldPresentNotification:))]
            fn should_present(
                &self,
                _center: &NSUserNotificationCenter,
                _notification: &NSUserNotification,
            ) -> bool {
                true
            }
        }
    );

    impl JeanNotificationDelegate {
        fn new(app: AppHandle) -> Retained<Self> {
            let this = Self::alloc().set_ivars(DelegateIvars { app });
            unsafe { msg_send![super(this), init] }
        }
    }

    static DELEGATE: OnceLock<Retained<JeanNotificationDelegate>> = OnceLock::new();

    pub fn install_delegate(app: &AppHandle) -> Result<(), String> {
        let center = default_center()
            .ok_or_else(|| "NSUserNotificationCenter unavailable (unbundled build)".to_string())?;
        let delegate = DELEGATE.get_or_init(|| JeanNotificationDelegate::new(app.clone()));
        unsafe {
            center.setDelegate(Some(ProtocolObject::from_ref(&**delegate)));
        }
        Ok(())
    }

    pub fn show_notification(
        app: &AppHandle,
        title: String,
        body: Option<String>,
        session_id: Option<String>,
    ) -> Result<(), String> {
        let app_for_thread = app.clone();
        let (tx, rx) = std::sync::mpsc::sync_channel(1);
        app.run_on_main_thread(move || {
            let result = deliver_on_main(&app_for_thread, title, body, session_id);
            let _ = tx.send(result);
        })
        .map_err(|error| error.to_string())?;
        rx.recv_timeout(std::time::Duration::from_secs(5))
            .map_err(|error| error.to_string())?
    }

    fn deliver_on_main(
        app: &AppHandle,
        title: String,
        body: Option<String>,
        session_id: Option<String>,
    ) -> Result<(), String> {
        install_delegate(app)?;
        let center = default_center()
            .ok_or_else(|| "NSUserNotificationCenter unavailable (unbundled build)".to_string())?;
        let notification = NSUserNotification::new();
        notification.setTitle(Some(&NSString::from_str(&title)));
        if let Some(body) = body {
            notification.setInformativeText(Some(&NSString::from_str(&body)));
        }
        if let Some(identifier) = notification_identifier(session_id.as_deref()) {
            notification.setIdentifier(Some(&NSString::from_str(&identifier)));
        }
        notification.setHasActionButton(false);
        center.deliverNotification(&notification);
        Ok(())
    }
}

/// Install the macOS notification-click delegate at startup so Notification
/// Center clicks work even before Jean has sent a banner this run.
#[cfg(target_os = "macos")]
pub fn install_click_handler(app: &AppHandle) {
    let app_for_thread = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Err(error) = macos::install_delegate(&app_for_thread) {
            log::debug!("macOS notification click handler unavailable: {error}");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{
        is_safe_session_id, notification_identifier, session_id_from_identifier,
        session_show_deep_link,
    };

    #[test]
    fn session_show_deep_link_accepts_uuids() {
        assert_eq!(
            session_show_deep_link("550e8400-e29b-41d4-a716-446655440000").as_deref(),
            Some("jean:///show?session=550e8400-e29b-41d4-a716-446655440000")
        );
    }

    #[test]
    fn session_show_deep_link_rejects_unsafe_ids() {
        assert_eq!(session_show_deep_link(""), None);
        assert_eq!(session_show_deep_link("jean:///evil"), None);
        assert_eq!(session_show_deep_link("id with spaces"), None);
        let too_long = "a".repeat(129);
        assert_eq!(session_show_deep_link(&too_long), None);
    }

    #[test]
    fn notification_identifier_roundtrips_session_id() {
        let identifier = notification_identifier(Some("session-1")).expect("safe id");
        assert_eq!(session_id_from_identifier(&identifier), Some("session-1"));
        assert_eq!(session_id_from_identifier("unrelated"), None);
        assert_eq!(session_id_from_identifier("jean-session:"), None);
        assert_eq!(session_id_from_identifier("jean-session:bad id"), None);
        assert_eq!(notification_identifier(Some("bad id")), None);
    }

    #[test]
    fn same_session_gets_unique_identifiers_that_still_roundtrip() {
        let first = notification_identifier(Some("session-1")).expect("safe id");
        let second = notification_identifier(Some("session-1")).expect("safe id");
        assert_ne!(first, second);
        assert_eq!(session_id_from_identifier(&first), Some("session-1"));
        assert_eq!(session_id_from_identifier(&second), Some("session-1"));
    }

    #[test]
    fn empty_session_id_is_rejected() {
        assert!(!is_safe_session_id(""));
        assert!(is_safe_session_id("abc_123-XYZ"));
    }
}

#[cfg(all(test, target_os = "windows"))]
mod windows_tests {
    use super::toast_app_id_for_exe_dir;
    use std::path::Path;
    use tauri_winrt_notification::Toast;

    #[test]
    fn unbundled_debug_builds_use_powershell_app_id() {
        let app_id = toast_app_id_for_exe_dir(Path::new(r"C:\repo\target\debug"), "io.jean.app");
        assert_eq!(app_id, Toast::POWERSHELL_APP_ID);
    }

    #[test]
    fn unbundled_release_builds_use_powershell_app_id() {
        let app_id = toast_app_id_for_exe_dir(Path::new(r"C:\repo\target\release"), "io.jean.app");
        assert_eq!(app_id, Toast::POWERSHELL_APP_ID);
    }

    #[test]
    fn packaged_builds_use_app_identifier() {
        let app_id = toast_app_id_for_exe_dir(Path::new(r"C:\Program Files\Jean"), "io.jean.app");
        assert_eq!(app_id, "io.jean.app");
    }

    #[test]
    fn unbundled_release_fast_builds_use_powershell_app_id() {
        let app_id =
            toast_app_id_for_exe_dir(Path::new(r"C:\repo\target\release-fast"), "io.jean.app");
        assert_eq!(app_id, Toast::POWERSHELL_APP_ID);
    }
}

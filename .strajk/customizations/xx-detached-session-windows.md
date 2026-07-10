# Detached Session Windows

## What

Adds a native-only action to detach the current Jean chat session into a separate
Tauri window. The detached window renders the same session directly, without the
main app chrome, so the user can keep one conversation visible while navigating
or working elsewhere in the main window.

## Why

Long-running or reference-heavy sessions are often useful side-by-side with the
project canvas or another session. A real OS window fits that workflow better
than another in-app modal because it can be moved, resized, focused, and managed
by macOS like any other workspace window.

## Behavior

- **Entry points**:
  - session modal header button
  - session tab context menu
  - shift-clicking a session in the sidebar
  - native session find surfaces: Cmd/Ctrl+P shows a detach icon and supports
    shift-click; Cmd/Ctrl+Shift+F supports shift-click and Shift+Enter
- **Native command**: `open_detached_session_window` creates or focuses a Tauri
  webview window labeled `detached-session-*`.
- **Bootstrap URL**: detached windows load `index.html?detached=session...` with
  encoded `sessionId`, `worktreeId`, `worktreePath`, optional `projectName`,
  and optional `sessionName`.
- **Detached app shell**: `App.tsx` detects the detached URL and renders
  `DetachedSessionWindow` instead of the normal main app chrome; the detached
  content does not add a second sticky header because the OS title already
  carries the project/session identity.
- **Chat isolation**: `ChatWindow` accepts a direct `sessionId` prop so detached
  windows render that session without relying on the main window's active-tab
  selection.
- **Web access**: the transport dispatch rejects the command and the UI hides the
  native-only detach affordances outside the Tauri desktop shell.
- **Window title**: native titles are structured as
  `Jean · <project name> · <session title>` (falling back to `Detached session`);
  the full worktree path stays in the bootstrap URL/state, not as persistent
  header chrome.
- **Window reuse**: detaching a session that already has a window updates and
  focuses the existing detached window instead of spawning duplicates.
- **Sidebar state**: sidebar sessions with an open detached window show a small
  detached-window icon; native open/close events keep the icon in sync.
- **Scratchpad parity**: detached windows must keep session scratchpad access
  available via Cmd/Ctrl+J (and respect the configured scratchpad keybindings)
  even though they do not render the normal `MainWindow` shell.

## Implementation notes

- Rust window creation, label sanitization, URL encoding, native IPC
  registration, and unit tests live in `src-tauri/src/lib.rs`.
- WebSocket dispatch handling lives in `src-tauri/src/http_server/dispatch.rs`.
- Tauri permissions for `detached-session-*` live in:
  - `src-tauri/capabilities/default.json`
  - `src-tauri/capabilities/desktop.json`
- Frontend URL parsing and command invocation live in
  `src/lib/detached-session-window.ts`.
- Detached rendering lives in `src/components/chat/DetachedSessionWindow.tsx`,
  including the lightweight scratchpad shortcut listener/host used in detached
  windows.
- Session-level UI entry points are wired through `SessionChatModal`,
  `WorktreeItem`, `SessionPalette`, and `UnreadBell`; the prompt toolbar
  intentionally does not expose detaching.
- Detached sidebar state lives in `src/lib/detached-session-state.ts` and is fed
  by native `detached-session-window-opened` / `detached-session-window-closed`
  events.

## Verification

- Manual native smoke test: user verified that detaching works.
- `bun run test -- src/components/chat/DetachedSessionWindow.test.tsx src/components/chat/detached-session-window.test.ts src/lib/detached-session-state.test.ts src/lib/detached-session-window.test.ts src/components/chat/ChatToolbar.test.tsx`
- `bun run rust:test detached_session_window_tests`
- `bun run check:all`
- `bun run tauri:build:fast`
- `codesign --verify --deep --strict src-tauri/target/release-fast/bundle/macos/Jean.app`

## Non-goals

- No web-browser popout implementation; this customization targets native Tauri
  windows.
- No multi-session detached dashboard; each detached window is scoped to one
  session.
- No persistent detached-window layout/state yet; Tauri opens with a sensible
  default size and focuses existing detached windows by session label.

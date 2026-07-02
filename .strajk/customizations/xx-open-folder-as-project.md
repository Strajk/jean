# Open a Folder as a Project (dock / "Open With")

## What

Let the user drop a directory onto the Jean dock icon or app-switcher tile, or
use Finder's "Open With → Jean" on a folder, and have Jean treat that folder as
"Add Existing Project" — the same flow as picking a folder via the in-app folder
picker, just skipping the picker.

Works both when Jean is already running and when the drop is what launches Jean
(cold start).

## Why

Adding an existing repo is one of the most common things I do, and the native
macOS gesture for "open this thing with that app" is dragging it onto the app
icon. It removes the open-dialog → navigate → select dance for repos I can
already see in Finder.

## Behavior

- Only directories are accepted; dropped files are ignored.
- Each dropped directory runs the existing "Add Existing Project" logic, so all
  its downstream behavior is inherited for free: git validation, the
  "not a git repo → run git init" guidance, auto-select/auto-open, and the
  "project already exists" message when re-dropping something already added.
- Multiple folders dropped at once are each added.

## Non-goals

- **Dropping a folder into the sidebar / window is intentionally not done.** The
  app disables Tauri's native webview drag-drop so the sidebar's tree-reordering
  drag library works; under that mode a folder dropped into the webview does not
  expose a real filesystem path (the WebView hides it), so it can't be resolved
  to a project. The dock / "Open With" gesture is the reliable path and covers
  the same intent.
- No new file type associations beyond folders; Jean does not claim to open any
  document/file types.

## Notes for re-implementation

- macOS only. Requires the app bundle to declare it can open folders
  (`public.folder`) so the dock icon highlights and the OS delivers the open
  event; otherwise the drop just bounces back with no event.
- The OS open event can arrive before the UI is ready (cold start), so the path
  must survive until the frontend mounts — buffer it natively and have the
  frontend drain it on mount, in addition to a live event for the
  already-running case. (Same "intent survives a remount" principle as the rest
  of the app — don't fire-and-forget across startup.)

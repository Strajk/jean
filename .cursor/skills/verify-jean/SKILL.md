---
name: verify-jean
description: Drives Jean's real Web Access UI via an isolated jean-server (not the mocked Playwright e2e suite and not the user's native Jean.app) to prove user-facing behavior. Use when verifying Jean UI, dashboard, onboarding, projects, command palette, settings, chat chrome, or after frontend/backend UI changes.
---

# Verify Jean

Jean is a Tauri desktop app. Agents cannot attach to the user's WKWebView, and `bun run test:e2e` runs a **mocked** Vite page on port 1421 (`__JEAN_E2E_MOCK__`). Proof of real behavior is an isolated **jean-server** (headless HTTP + WebSocket) plus a browser.

Read [features/README.md](features/README.md) before driving. Drive from that map; one convenient entry point is incomplete when a feature lists others.

## Launch

From repo root:

```bash
.cursor/skills/verify-jean/scripts/launch
```

That command:

1. Builds `dist/` with `bun run build` if `dist/index.html` is missing.
2. Builds `src-server/target/debug/jean-server` and starts it in a new session (`scripts/daemonize`) with `JEAN_DATA_DIR` under `$TMPDIR/jean-verify-*`, `JEAN_HOST=127.0.0.1`, a free port, and a one-off token. The process outlives the helper (a normal background job is SIGTERM'd with the launch process group).
3. Waits for log line `Jean server listening on` and `GET /healthz` → `{"ok":true}`.
4. Writes `.cursor/skills/verify-jean/.run/env` (`VERIFY_URL`, `VERIFY_PID`, `VERIFY_DATA_DIR`, …).

Ready when `scripts/doctor` prints `OK`. First `jean-server` compile can take several minutes.

**Never** launch or drive:

- `src-tauri/target/release-fast/bundle/macos/Jean.app` (user's daily app; data dir is not isolatable)
- `$HOME/Library/Application Support/com.jean.desktop`
- Default Web Access port **3456** unless this run's env file says that port
- A Jean process you did not start with `scripts/launch`

Two verify instances are allowed only on different ports and data dirs. `launch` reuses a still-alive pid from `.run/` instead of starting a second copy.

Teardown: `scripts/cleanup` (see Cleanup). After a failed iteration, run cleanup before the next launch.

## Doctor

```bash
.cursor/skills/verify-jean/scripts/doctor
```

Read-only. Requires: pid alive and looks like `jean-server`, data dir is `*/jean-verify-*` and not the user's app-support path, `/healthz` and `/readyz` ok, `VERIFY_URL` returns HTML, listen port owned by that pid.

Run doctor before the first drive, after any failed drive, and whenever the UI looks wedged. A passing doctor with a stuck dialog is still stuck: dismiss overlays or cleanup + relaunch.

## Drive

Source of truth for the current URL:

```bash
# shellcheck disable=SC1091
source .cursor/skills/verify-jean/.run/env
echo "$VERIFY_URL"
```

Open `$VERIFY_URL` (already has `?token=`). Prefer accessible names and dialog titles over coordinates.

**Cursor browser tools** (this workspace): `browser_navigate` → `browser_lock` → `browser_snapshot` → click/type by ref → `browser_take_screenshot`. Unlock when finished.

**agent-browser** (fallback CLI):

```bash
source .cursor/skills/verify-jean/.run/env
AGENT_BROWSER_PROFILE="$VERIFY_DATA_DIR/browser-profile" agent-browser open "$VERIFY_URL"
agent-browser snapshot
```

Stable handles used in the feature map:

| Surface | Handle |
|---|---|
| Empty home | heading `Welcome to Jean!` |
| First project | button `Add Your First Project` |
| Setup incomplete | button `Complete Setup` |
| Onboarding | dialog title `Welcome to Jean`; heading `How will you use Jean?`; button `Continue` |
| Feature tour | dialog title `Start with the Magic Menu`; button `Skip` |
| New project | dialog title `New Project`; `Add Existing Project` / `Initialize New Project` / `Clone from Remote` |
| Directory picker (web) | dialog `Browse directories`; textbox `Current path`; button `Select current folder` |
| Command palette | `Meta+K` or `Control+K`; dialog `Command Palette`; combobox placeholder `Type a command or search...` |
| Session jump | `Meta+P` / `Control+P`; dialog `Go to Session` |
| Settings | title-bar gear (tooltip `Settings`, no accessible name); shortcut `mod+comma`; dialog title `Settings` (sr-only) |
| Theme via palette | command `Switch to Light Mode` / `Switch to Dark Mode` |

`mod` is Command in the native app and typically Control in Web Access. Palette `k`/`p` handlers accept either Meta or Control.

Dismiss blocking overlays before other recipes:

1. If `How will you use Jean?` is visible, that is onboarding, not the dashboard.
2. If backends on this machine are already installed+authenticated, onboarding often auto-closes. Wait for `/readyz` and a second snapshot before clicking through.
3. Feature tour: click `Skip` (or press `s`).
4. Onboarding has `preventClose`; there is no reliable overlay-click dismiss. Use `Continue`, then `Skip for Now` on CLI steps if the wizard stays open.

Do not use `bun run test:e2e` as proof. Do not call Zustand setters or Tauri invoke from the console as proof.

## Evidence

Write under `.cursor/skills/verify-jean/artifacts/<feature-id>/`. Cleanup must not delete this directory.

For each driven entry point capture:

- The action (command or click name) and the resulting UI, not only the last screen
- An ARIA/accessibility snapshot (`browser_snapshot` output or `agent-browser snapshot`) saved as `aria.txt`
- A screenshot that shows Jean's identity (`Welcome to Jean!`, `Settings`, project name, etc.) as `screen.png`
- Side effects when the recipe mutates: `VERIFY_DATA_DIR/projects.json` after add-project; theme class/`Switch to Light Mode` disappearing after a theme command

A snapshot of a mock page on `:1421` is not proof. A screenshot of the user's real Jean.app is not this skill's proof.

## Cleanup

```bash
.cursor/skills/verify-jean/scripts/cleanup
```

Sends TERM (then KILL) to **the pid in `.run/` only**. Deletes `$VERIFY_DATA_DIR`. Leaves `artifacts/` and the last `jean-server.log`.

Never `killall Jean`, never kill by window title, never `rm` the user's `com.jean.desktop` directory.

## Helpers

All executable; run from repo root (or any cwd; they locate the repo themselves).

| Script | What it does |
|---|---|
| `.cursor/skills/verify-jean/scripts/launch` | Isolated jean-server + `.run/env` (detaches via `scripts/daemonize`) |
| `.cursor/skills/verify-jean/scripts/daemonize` | Used by launch only; do not invoke by hand |
| `.cursor/skills/verify-jean/scripts/doctor` | Health / isolation check |
| `.cursor/skills/verify-jean/scripts/cleanup` | Stop that pid, delete temp data, keep artifacts |

Keep the map honest with `/maintain-verification-skill`.

# Dashboard

Dashboard is the home screen when no chat session is open: an empty welcome, a first-project button, or a grid of existing projects.

## Sub-features

- `dash-empty` shows `Welcome to Jean!` with `Add Your First Project` when setup is complete and no projects exist.
- `dash-setup` shows `Complete Setup` instead when no authenticated AI backend is ready.
- `dash-grid` lists project names as buttons once at least one project exists.
- `dash-add` opens New Project from the empty-state or grid Add Project control.

## How to get to it (user POV)

- Open `$VERIFY_URL` with no project selected (fresh isolated data dir).
- After adding projects, land here by having no project selected; click a project card to leave for that project's canvas.
- Choose `Add Your First Project` or `Add Project` on this screen.

## Driving it with browser

Preconditions:

- `scripts/doctor` reports OK.
- Onboarding and feature tour are not covering the page (see onboarding.md).
- Isolated data dir has no `projects.json` yet, unless proving `dash-grid`.

- **Empty home.** Open `$VERIFY_URL`. Snapshot until a heading `Welcome to Jean!` is visible and no dialog titled `Welcome to Jean` with `How will you use Jean?` is open. The main button is `Add Your First Project` (`dash-empty`) or `Complete Setup` (`dash-setup`).
- **Open add-project.** Choose `Add Your First Project`. A dialog titled `New Project` appears with `Add Existing Project`.
- **Grid (only if a project was added).** Reload `$VERIFY_URL`. The heading `Welcome to Jean!` remains and a button named after the project is visible; `Add Your First Project` is gone.
- **Proof.** Save `artifacts/dashboard/aria.txt` and `artifacts/dashboard/screen.png`. The heading `Welcome to Jean!` is in both. Record which CTA was shown.

## Gotchas

- Dialog title `Welcome to Jean` is onboarding; the home heading is `Welcome to Jean!` (exclamation). Do not treat the wizard as the dashboard.
- `Complete Setup` means `dash-add` is blocked until onboarding finishes or a backend is ready. Report `dash-empty` as unverified in that case; prove `dash-setup` instead.
- Playwright e2e empty copy `Your imagination is the only limit` is the **project canvas** with no worktrees, not this home screen.
- Title-bar Settings has no accessible name. Do not require it for dashboard proof.
- Isolated jean-server still uses the host `PATH`. CLI update toasts (for example OpenCode) can appear over the empty home; they are not part of dashboard proof.

# Add a project

Add a project registers a git repository with Jean so it appears on the home grid and in the sidebar.

## Sub-features

- `add-open` opens the New Project dialog from home, palette, or Enter on the empty home.
- `add-existing` picks an existing git folder via the web directory browser.
- `add-init` creates a new git folder (`Initialize New Project`).
- `add-persist` shows the project on home after reload.

## How to get to it (user POV)

- Empty home: `Add Your First Project` (or Enter when that screen is focused).
- Home grid: `Add Project`.
- Command palette: `Add Project` (only if an AI backend is installed).

## Driving it with browser

Preconditions:

- `scripts/doctor` reports OK.
- Dashboard is visible (onboarding dismissed).
- A throwaway git repo exists **outside** `$VERIFY_DATA_DIR`, e.g. `$TMPDIR/jean-verify-fixture-repo` with at least one commit. Do not add the user's real working copies.
- Isolated Jean has no project with that folder name yet.

- **Open dialog.** Choose `Add Your First Project`. Dialog title `New Project` appears.
- **Existing path.** Choose `Add Existing Project`. On Web Access this opens `Browse directories` (native OS picker does not run). Fill `Current path` with the fixture repo path, confirm with Enter, then `Select current folder`.
- **Saved.** `New Project` closes. Home shows a button named after the repo directory. `projects.json` under `$VERIFY_DATA_DIR` contains that path.
- **Reload.** Open `$VERIFY_URL` again. The same project button is still there.
- **Proof.** Save `artifacts/add-project/aria.txt`, `artifacts/add-project/screen.png`, and a copy of `projects.json` as `artifacts/add-project/projects.json`.

## Gotchas

- Palette `Add Project` is hidden until `hasInstalledBackend()` is true. Use the home button if the command is missing.
- Web Access cannot use the macOS folder picker. If `Browse directories` does not appear, you are not on this harness.
- A folder that is not a git repo opens git-init UI instead of succeeding. Use a real repo with a commit.
- Adding a repo from the user's home projects list pollutes the isolated instance only; still prefer a fixture repo so proof is attributable to this run.

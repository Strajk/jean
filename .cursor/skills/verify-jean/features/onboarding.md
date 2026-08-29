# Onboarding

Onboarding is the first-run setup wizard and the optional feature tour. It can block the dashboard until dismissed or completed.

## Sub-features

- `onboard-usage` asks `How will you use Jean?` with Local / Remote and `Continue`.
- `onboard-backends` continues into AI backend install (`Welcome to Jean` / `Install AI Backends`).
- `onboard-skip` leaves the wizard via `Skip for Now` on CLI steps, or auto-close when a backend plus GitHub CLI are already ready.
- `tour-skip` dismisses the feature tour from `Start with the Magic Menu` via `Skip`.

## How to get to it (user POV)

- Fresh isolated data dir: the app may open the wizard by itself after CLI status loads.
- Empty home `Complete Setup` reopens it.
- Command palette: `Show Onboarding Tour` and `Install AI Backends`.

## Driving it with browser

Preconditions:

- `scripts/doctor` reports OK.
- Browser is on `$VERIFY_URL`.

- **Detect.** Snapshot. If a dialog title is `Welcome to Jean` and the body has `How will you use Jean?`, you are in `onboard-usage`. If the heading is `Start with the Magic Menu`, you are in `tour-skip`.
- **Wait for auto-close.** If backends on this host are already authenticated, wait and snapshot again. The wizard may close without clicks. That still counts as `onboard-skip` if the dashboard heading appears.
- **Usage continue.** Choose `Continue` (Local is the default). The dialog stays Jean-branded and moves off the usage-mode copy.
- **Skip CLI.** On a CLI setup step, choose `Skip for Now` if it exists. Repeat until the dialog closes or `Setup Complete` / `Get Started` appears.
- **Tour.** If `Start with the Magic Menu` is visible, choose `Skip`. The tour closes and `has_seen_feature_tour` is persisted in the isolated data dir.
- **Proof.** Snapshot after the overlay is gone: heading `Welcome to Jean!` is in the page, not inside the wizard. Save `artifacts/onboarding/aria.txt` and `artifacts/onboarding/screen.png`.

## Gotchas

- The wizard sets `preventClose`. Escape / overlay click is not a valid dismiss path.
- Auto-close needs GitHub CLI **and** at least one authenticated AI backend. Missing either keeps the wizard open.
- `Skip for Now` is on CLI install/auth steps, not on the usage-mode screen.
- Feature tour `Skip` is different from onboarding skip. Pressing `s` also skips the tour when it has focus.
- Do not complete real CLI login in a verify run unless the recipe under test is auth itself.

# Settings

Settings is the preferences dialog: appearance, backends, Web Access, keybindings, and other panes.

## Sub-features

- `settings-open` opens the dialog from the title-bar control or `mod+comma`.
- `settings-pane` switches to Appearance (and other sidebar entries).
- `settings-theme` changes Light / Dark / System from the Appearance pane.
- `settings-close` dismisses the dialog and keeps the theme.

## How to get to it (user POV)

- Title-bar gear control (tooltip `Settings`; no `aria-label`).
- Shortcut `mod+comma` (`Control+,` on typical Web Access, `Command+,` in the native app).
- Usage menu: `Open Usage Details` lands on the Usage pane.

There is no command-palette item named Settings; use the gear or shortcut.

## Driving it with browser

Preconditions:

- `scripts/doctor` reports OK.
- Dashboard is visible.

- **Open.** Press `Control+,`. A dialog with accessible name `Settings` appears (title is visually sr-only; breadcrumb may show `Settings`).
- **Appearance.** Choose sidebar item `Appearance`. A theme control with options `Light`, `Dark`, and `System` is visible.
- **Change theme.** Choose `Light` if the UI is dark, otherwise `Dark`. Close Settings. The page background matches the choice. Reopen Settings → Appearance and confirm the same value is selected.
- **Proof.** Save `artifacts/settings/aria.txt` and `artifacts/settings/screen.png` while Settings is open on Appearance, with the theme control visible.

## Gotchas

- The gear button has no accessible name. Prefer the shortcut or a snapshot tooltip, not `getByRole('button', { name: 'Settings' })`.
- Keyboard cheatsheet (`mod+/`) is native-only; it no-ops on Web Access.
- Do not toggle Web Access server settings on this isolated instance in a way that rebinds the port out from under `$VERIFY_URL`.
- Theme also changes via command palette; that path belongs to command-palette.md. This feature's proof is the Settings pane control.

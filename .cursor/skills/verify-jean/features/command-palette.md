# Command palette

Command palette lets the user search and run app commands without hunting through menus.

## Sub-features

- `palette-open` opens from the keyboard on Web Access.
- `palette-filter` narrows the list as the user types.
- `palette-run` executes a visible command (Add Project or a theme switch).
- `palette-empty` shows `No results found.` for a nonsense query.

## How to get to it (user POV)

- Press `Meta+K` or `Control+K` (both are wired).
- Dock / burger control labeled `Command Palette` when that chrome is visible.

## Driving it with browser

Preconditions:

- `scripts/doctor` reports OK.
- Dashboard is visible; no other modal open (onboarding/tour/settings closed).

- **Open.** Focus the page (click the `Welcome to Jean!` heading if needed) and press `Control+K`. Dialog title `Command Palette` appears. The combobox placeholder is `Type a command or search...`.
- **Filter.** Type `Add Project`. A command named `Add Project` is listed, or the list is empty because no backend is installed — then type `Light` or `Dark` instead and use the matching `Switch to … Mode` command.
- **Run.** Activate the chosen command. The palette closes. For Add Project, `New Project` opens. For a theme command, the palette closes and the opposite theme command appears the next time it opens.
- **Miss.** Reopen, type `zzzzzz-jean-verify`. Status `No results found.` is visible.
- **Proof.** Snapshot the open palette with a real query before closing. Save `artifacts/command-palette/aria.txt` and `artifacts/command-palette/screen.png` showing title `Command Palette`.

## Gotchas

- `Meta+P` / `Control+P` opens `Go to Session`, not this palette.
- `mod+shift+p` is the provider dropdown in chat, not the command palette.
- Pointer selection on palette items is disabled; activate with keyboard (Enter) if clicks no-op.
- Theme commands are hidden when that theme is already active. Assert the command that remains.

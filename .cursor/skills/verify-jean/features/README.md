# Jean verification map

This directory is the maintained source for verifying Jean's user-facing Web Access UI. Read this index before driving, then use the matching feature file as the recipe.

## Baseline preconditions

- Start Jean with `.cursor/skills/verify-jean/scripts/launch` so data lives under `$TMPDIR/jean-verify-*`.
- Run `.cursor/skills/verify-jean/scripts/doctor` and require the printed URL, pid, and data directory.
- Open `$VERIFY_URL` (token already in the query). The page must be this isolated server, not `localhost:1421` and not the user's native app.
- Never drive a Jean you did not start with `scripts/launch`.
- Dismiss onboarding / feature tour before recipes that assume the home screen (see [onboarding](./onboarding.md)).

## Driving conventions

- Start every recipe from the baseline state unless its preconditions say otherwise.
- Prefer dialog titles, button names, and headings over CSS or coordinates.
- Treat every command as literal. Keep quoted names unchanged.
- Run browser actions against `$VERIFY_URL` with Cursor browser tools or `agent-browser`.
- Restore fixture data after a mutation. Do not remove proof artifacts during cleanup.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- UI proof includes an ARIA snapshot and a screenshot with Jean's identity visible.
- Mutation proof includes a second view (reopen a dialog, reread `projects.json`, or reopen Settings).
- Record the feature ID and entry point used with every artifact.
- Report an unreachable path with the attempted command and the unmet precondition.
- Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with browser` starts with `Preconditions:` and uses labeled bullets that pair each user action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

Keep implementation details out of the map. Name only user paths, stable handles, required state, commands, and observable proof.

## Features

- [Dashboard](./dashboard.md) covers the empty home, first-project CTA, and project grid.
- [Onboarding](./onboarding.md) covers first-run setup, skip/complete, and the feature tour.
- [Add a project](./add-project.md) covers New Project, existing-repo browse, and persistence.
- [Command palette](./command-palette.md) covers opening the palette and running a command.
- [Settings](./settings.md) covers opening preferences and changing appearance.

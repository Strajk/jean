# Session status legend tooltip

## What

Hovering a session **status dot** opens a custom tooltip that lists every
possible session status — Idle, Planning, Vibing, Yoloing, Waiting, Permission,
Review, Completed — each with its own colored indicator and a one-line
explanation, and **highlights the row matching the dot's current status**. So a
single hover both reports the current value and teaches the whole status system
at once.

This applies to the session-status dots everywhere they appear: the sidebar's
per-session rows, the sidebar's worktree-summary dot, the canvas session list
rows, and the session tabs in the session modal.

## Why

The status dot conveys state through color/shape/animation alone, which isn't
self-explanatory. The worst case: a blinking yellow dot can mean either
"Waiting" (needs your answer) or "Permission" (needs you to approve a tool) —
identical colors, very different meanings — and a bare `title` tooltip only
names the one current state without teaching what the others look like. Showing
the full legend with the current row highlighted turns every hover into a
mini-lesson, so users learn the vocabulary instead of memorizing colors.

This replaces the plain native `title` hover on the session-status dots only
(see `xx-indicator-hover-titles.md`); all the other indicators it covers (tool
icons, spinners, review severities, web-access dot, etc.) keep their native
titles.

## Scope

- Only the **session-status** dots get the legend. Other status indicators are
  untouched.
- The legend is a single shared component, so the eight statuses, their
  descriptions, and their visuals are defined once and stay consistent across
  every place a dot appears.
- The worktree-summary dot aggregates multiple sessions, so its highlighted row
  is a best-effort derivation from the dot's visual state (a generic "loading"
  operation highlights nothing, since that's not a session lifecycle state).
- The native browser `title` on these dots is suppressed so it doesn't
  double up with the custom tooltip.
- Tooltip opens to the side next to sidebar/list dots, and downward from the
  horizontal session tabs.

## Non-goals

- No interactivity in the tooltip — it's read-only/teaching, not a place to act
  on the status (approving permissions etc. stays in the chat view).
- No change to how statuses are computed or to any other indicator's hover
  behavior.

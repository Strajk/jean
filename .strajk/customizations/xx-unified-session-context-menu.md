# Unified Session Context Menu

## What

Makes the right-click context menu identical everywhere a single session is
represented — the horizontal session tabs in the chat header and the vertical
session rows in the sidebar. Both surfaces point at the same session, so they
offer the same set of actions in the same order.

## Why

The two menus had drifted apart and exposed different actions: the sidebar had
Recap, Plan, and Mark Unread/Read but no Detach or Reconnect; the chat header
had Detach and Reconnect but no Recap, Plan, or Unread toggle. There is no
reason a session's available actions should depend on which list it's being
viewed from — it's the same session either way. A consistent menu is less
surprising and removes the "where do I right-click to get X" friction.

## Behavior

Both context menus expose the same actions, in this order:

- Rename
- Add / Remove Label
- Mark for Review / Mark as Idle
- Mark as Unread / Mark as Read (only when the session can be unread)
- Detach Session (native app only, when a worktree path is known)
- Copy Resume Command (when a resume command exists)
- Reconnect (when the session can be reconnected)
- — separator —
- Recap
- Plan (disabled when the session has no plan)
- Archive Session
- — separator —
- Delete Session

Conditional items still hide themselves when not applicable (e.g. Detach only in
the native app, Reconnect only for reconnectable sessions), so the visible menu
adapts to the session — but the menu definition is the same in both places.

## Implementation notes

- The action list lives in one shared component that renders the menu items;
  each surface keeps its own context-menu trigger/wrapper and passes in the
  call-site-specific mechanics (rename, label, archive, delete) as callbacks,
  since those are wired differently in the two places. Everything else
  (review/unread toggles, recap, plan, detach, resume, reconnect) is
  self-contained because it only touches global stores/services.

## Verification

- `bun run check:all` (typecheck, lint, frontend tests, Rust tests) — green.

## Non-goals

- Not changing which actions exist overall — only unifying the two menus around
  the union of what they already had.
- Not touching the modal header's standalone detach toolbar button.

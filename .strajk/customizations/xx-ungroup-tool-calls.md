# Toggle Grouping of Consecutive Tool Calls

## What

Add a preference to disable the automatic collapsing of consecutive tool calls
(and thinking blocks) into a single stacked group in the chat transcript. When
disabled, every tool call renders on its own row instead of being merged into
one collapsible block. Default: grouping on (upstream behavior).

## Why

Upstream unconditionally collapses any run of 2+ consecutive tool calls into a
single "stacked" block. That's tidy for skimming, but it hides the individual
calls behind one expander — you lose the at-a-glance sequence of what the agent
actually did, and you have to expand to inspect any single call. Some of us
prefer the full, ungrouped timeline where each tool call is its own visible row.
Making it a preference keeps the tidy default for those who want it while letting
power users opt into the verbose view.

## Scope

- Add a preference toggle "Group consecutive tool calls" under the chat display
  settings, next to the existing "Expand tool calls by default" toggle. Default:
  on.
- When **on** (default): consecutive tool calls / thinking blocks collapse into a
  single stacked group exactly as upstream does.
- When **off**: skip the stacking step so each tool call and thinking block
  renders as its own standalone row, in order.
- Applies to both the completed-message transcript and the live-streaming
  message view so behavior is consistent while a turn is in flight.
- The setting is persisted like other app preferences.

## Non-goals

- Does not change how a single (non-grouped) tool call renders.
- Does not change the separate "compact chat view" ticker or the
  Task/sub-tool nesting — only the consecutive-stackable grouping.

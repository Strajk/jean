# Collapsible Prompt Input

## What

- Add a small collapse control in the bottom-right corner of the chat prompt
  input (the unified textarea + toolbar container).
- Tapping it hides the entire prompt input — textarea, attachments, toolbar,
  and any queued-prompts panel — and replaces it with a small circular bubble
  anchored in the bottom-right corner.
- Tapping the bubble expands the prompt input again.
- While collapsed, the conversation/message area must expand to fill the full
  vertical space down to the bottom edge of the screen — the input must not
  leave any reserved/trimmed gap at the bottom. The bubble floats as an overlay
  and does not consume layout height.
- Works on both desktop and mobile.

## Why

- The prompt input is always visible and always fully expanded, consuming a lot
  of vertical space. On mobile especially, it obstructs the conversation.
- A quick collapse/expand toggle lets the user reclaim that space to read the
  transcript, then bring the input back with one tap — without losing draft
  state (the input is hidden, not unmounted/reset).

## Scope

- Collapsed state is transient/local to the chat view (resets to expanded on
  remount). It is not persisted — expanded is the safe default.
- The collapse trigger lives in the bottom-right corner. The toolbar reserves a
  little right-edge padding so the trigger never overlaps toolbar controls (the
  Send button can occupy the far right on mobile where the toolbar fills the
  full width).
- The collapsed bubble uses a chat/prompt affordance so it reads as "reopen the
  prompt".

## Non-goals

- No persistence of the collapsed state across sessions or app restarts.
- No keyboard shortcut (click/tap only) — can be added later if wanted.
- Does not change send/queue behavior; collapsing is purely a view toggle.

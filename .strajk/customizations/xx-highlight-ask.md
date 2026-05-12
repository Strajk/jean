# Ask About Highlighted Text (Ephemeral Side Discussions)

## What

Lets the user select any text in a chat message and ask a side question about it
("explain this term", "what does this acronym mean", "summarise this in plain
English"). The Q&A appears in a small floating panel anchored to the selection,
and **never enters the main session log** — it doesn't get sent back to Claude
as conversation context on the next turn, doesn't show up in the message list,
doesn't count toward the session's token usage history.

Each side discussion is anchored to a yellow highlight (the same persistent
highlight feature Jean already has). The highlight stays after the Q&A is done,
and hovering over it later offers an "Open thread" button to revisit the
answer.

The discussion runs in a detached background process. The user can close the
panel while it's still streaming, do other things, and reopen it later — the
answer keeps streaming and is reflected when they come back.

## Why

A common need while reading a long Claude response is to clarify a single
sentence or term without disrupting the main task. Today the only way to do
this is to type a follow-up message into the session — which:

1. Pollutes the conversation history (Claude will treat the clarification as
   context for the *next* turn).
2. Pushes the actual work off-screen.
3. Feels heavy for a "btw" question.

The whole feature is built around the principle that asking a side question
should feel as casual as highlighting text in a PDF reader.

## Scope

In scope:

- "Ask about this" entry point alongside the existing "Highlight" button in
  the selection popover.
- A third selection action: "Copy as markdown" (since we were doing UI work on
  the popover anyway, and copying selected text as actual markdown — with
  code fences, links, etc. preserved — is a generally useful adjacent feature).
- Floating side panel showing quoted text + input + streaming answer, with
  proper markdown rendering of the answer (code blocks, lists, tables, etc.).
- Background-running ephemeral Claude process that survives the panel being
  closed.
- Revisit affordance on existing highlights ("Open thread" appears on hover
  when a thread is anchored to that highlight).
- Cancel + discard.
- Panel is resizable from its bottom-right corner (drag to grow/shrink).
- Panel is movable: drag its header to reposition it anywhere on screen
  (clamped to the viewport). Reopening for a different highlight re-anchors to
  that selection rather than keeping the previous dragged spot.
- Panel renders at the very top stacking layer (above the sidebar, titlebar,
  and all popovers) regardless of where it is mounted in the component tree.
- Send the full text of the source message to the LLM alongside the
  highlighted snippet, so references like "this function" / "that approach"
  can be resolved without a clarification round-trip.
- Multi-turn follow-ups inside a thread. After an answer settles, the input
  reappears so the user can ask a follow-up; prior completed turns are sent as
  context so references to earlier answers resolve. Each turn still re-spawns a
  fresh one-shot ephemeral process (no session to resume) — the conversation
  history is embedded in the prompt.
- Persistence across app restart. Threads (all turns + answers) are saved to
  disk and restored on launch. Any turn that was mid-stream when the app
  closed is shown as cancelled on restore (its process can't survive a
  restart), with its partial answer preserved so the user can re-ask.

Out of scope (deliberately, to make this trivially revertible and testable):

- Resuming an in-flight thread's streaming after an app restart. The partial
  answer is kept but the turn is marked cancelled, not continued.
- Persisting the resized panel size across panel reopens. Default size always
  on reopen.
- OpenCode / Cursor backends. Side discussions intentionally don't mirror the
  main chat backend; they use a dedicated "Ask about this backend" preference
  with fixed non-interactive models: Claude CLI Sonnet or Codex CLI GPT-5.5.
- Visual indicator on highlights that have a thread (e.g. a tiny dot).
  Discoverability is via hover only.
- Sharing context across the whole conversation. The thread only sees the
  highlighted text + its source message, not the rest of the chat.

## Behaviour

### Triggering

- User selects text in a chat message → selection popover appears with
  **three** opaque buttons (positioned just above the selection's right edge,
  clamped to the viewport so it never goes off-screen):
  - **Yellow "Highlight"** — creates a persistent yellow highlight, no thread.
  - **Blue "Ask about this"** — also creates a yellow highlight (so the thread
    has an anchor) AND opens the side panel ready for the user's question.
  - **Slate "Copy as markdown"** — copies the selection to the clipboard,
    preserving markdown formatting recovered from the rendered DOM (inline
    code, bold, links with URLs, code fences, lists, headings).
- Buttons use fully opaque colours so they pop against busy chat content.

### The panel

- Anchored near the selection (clamped to viewport — never off-screen even
  if the selection is at the edge).
- Sits visually above everything (above the sidebar, titlebar, and other
  popovers). It is rendered at the document's top stacking layer so it is never
  obstructed by surrounding UI no matter where it is anchored.
- In the initial (empty) phase — before a question is sent — the panel is
  short, sized to just the quoted text plus the question input, so the message
  underneath stays readable while the user decides what to ask. It grows to the
  full roomy reading height once an answer starts streaming.
- Default (post-answer) size is roomy enough to read; drag the bottom-right
  corner to resize.
- Drag the header to move the panel anywhere on screen (clamped to the
  viewport). Header buttons (close/discard) don't start a drag.
- Header: small dot + "Ask about selection" + spinner while streaming +
  close button + (when finished/errored) discard button.
- Body, top: quoted text snippet (dim, italic, line-clamped to 3 lines,
  selectable).
- Body, middle: the full ordered list of turns — each is the user's question
  followed by the streaming/finished answer **rendered as markdown** (same
  renderer the main chat uses — full GFM support, code highlighting, copy
  buttons on code blocks), with a blinking cursor while the latest answer
  streams. Turns are separated by a subtle divider. All body text is
  user-selectable.
- Footer: input field + send button (Enter to send) — shown for the first
  question and again after each answer settles, so the user can ask follow-ups;
  "Cancel" link while streaming.
- Esc closes the panel. Outside-click closes the panel. **Closing does NOT
  cancel the underlying Claude process** — that's the whole point.

### Revisiting an in-flight or completed thread

- **Clicking directly on a yellow highlight that has a thread reopens the
  panel** — no need to hover and aim for a button. This is the primary,
  fastest path.
- Hovering over the highlight still shows the remove (X) button plus a blue
  "Open thread" button, kept for discoverability.
- Either path reopens the side panel, showing whatever has streamed in so far
  (or the final answer if it's done).
- Clicking a highlight that has no thread does nothing special (default
  behaviour), and clicking is ignored while a text selection is in progress.

### Cancel / discard

- "Cancel" while streaming kills the detached Claude process and marks the
  thread as cancelled. The thread + answer-so-far stay in memory; user can
  discard them or just close.
- "Discard" (visible after done/error/cancelled) removes the thread from
  memory. The yellow highlight stays — user can re-ask if they want.
- Removing the underlying highlight does NOT auto-discard the thread (it
  becomes unreachable, but in-memory state is harmless and clears on app
  restart).

## Backend constraints

The side discussion must:

1. Spawn its own detached process so the work survives the panel closing.
2. Use `--no-session-persistence` (Claude CLI flag) so it doesn't pollute the
   user's local Claude session store. The conversation must be invisible to
   anything outside this feature.
3. Disable tools entirely (`--allowed-tools ""` and `--permission-mode plan`).
   Side discussions are pure Q&A; the backend should be incapable of editing
   files even if Claude tried.
4. Stream output incrementally to the frontend so the user sees text appear
   in the panel as it's generated.
5. Be cancellable by killing the process group (no special server-side
   interrupt — there's no server).
6. Accept both the highlighted snippet AND the full source message as
   separate prompt fields, so the model can disambiguate references. The
   source message is capped at ~8k chars to avoid runaway prompts.
7. Tell the model that the highlighted text is the focus of the question
   and the surrounding message is just context — don't summarise the
   surrounding message unless asked.
8. Accept prior completed turns as conversation history for follow-up
   questions, embedded directly in the prompt (there is no session to resume
   under `--no-session-persistence`). Each turn is a fresh one-shot spawn.

The temp NDJSON files used to bridge the CLI and the frontend should be
cleaned up when the thread finishes. The persisted threads blob is separate
and lives next to them under the app data dir.

## Adjacent fix bundled into this customization

A pre-existing bug in the highlight-rendering code surfaced once the panel
was added: when navigating away from a session and back, yellow highlights
sometimes didn't re-paint because the message DOM hadn't rendered yet by the
time the re-apply timer fired. Fixed by watching for new message-shaped
elements in the scroll container and re-applying when they appear. Applies
to all yellow highlights (Ask-created or otherwise).

## Non-goals

- Replacing the main chat. This is for marginal "btw" questions, not full
  conversations. If you need real back-and-forth, use a regular session.
- Costing nothing. Every Q&A is a real Claude API call. Token usage is not
  surfaced in the UI — be aware that opening lots of threads is not free.

## Reverting

Designed to be reverted as a single git commit:

- One new Rust module under `src-tauri/src/chat/` exposing four Tauri commands
  (`start_highlight_thread`, `cancel_highlight_thread`, `save_highlight_threads`,
  `load_highlight_threads`) and emitting events with names prefixed
  `highlight-thread:`.
- Four new frontend files: a Zustand store for thread state, a floating panel
  component, a hook wiring the Rust streaming events into the store, and a hook
  that loads/saves threads to disk (mounted in MainApp).
- Tiny additive edits in: chat module entry point, Tauri command handler
  list, WebSocket dispatch, the existing selection popover (three extra
  buttons + viewport clamping helper + click-to-open-thread), the existing
  text-highlight hook (the re-paint fix described above), ChatWindow (mounting
  the panel + the events hook), and MainApp (mounting the persistence hook).
- One new dependency: `turndown` (HTML → markdown, for the "copy as
  markdown" button).

All non-additive edits are flagged with a `// [STRAJK FORK]` marker comment so
they're trivial to spot and revert.

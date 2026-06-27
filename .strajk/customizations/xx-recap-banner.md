# Recap UX (banner instead of modal + configurable instruction)

Two related changes to the end-of-turn recap feature. They share a name because they both reshape how the recap is surfaced and authored, and they touch the same mental model — but they're independently useful and can be reverted independently.

## 1. On-demand recap (digest) surfaced as a banner in chat, dialog on canvas

### What

Keep the "Create Recap" action working as an on-demand, AI-generated session **digest** (a two-field summary: overall chat goal/progress + last action). In the chat session view, surface it as a non-blocking sticky banner pinned above the message scroll area; on the canvas/dashboard view (where there is no chat to scroll), surface it as a modal dialog.

> **Important context for re-implementers:** upstream Jean later *deleted* its
> entire on-demand digest system (the recap dialog, the `SessionDigest` type,
> the digest-generation backend command, and the session-recap preferences) and
> replaced it with an automatic per-turn `## Recap` block injected via the system
> prompt (that's Part 2 below — the configurable instruction). As a result, the
> on-demand digest feature described here is **entirely fork-owned**: the digest
> backend command, types, store state, preferences, banner, and canvas dialog all
> have to be re-introduced by the fork, not just "swap a dialog for a banner".
> The two parts coexist: Part 2's automatic `## Recap` is per-turn; this part is
> an on-demand summary of the *whole* session.

### Why

The original recap was a modal that overlays the entire chat with a dark backdrop, preventing scrolling and reading the session while the recap generates — annoying because generation takes several seconds, during which the user is locked out of the chat. A banner keeps the chat readable; the canvas keeps a modal since there's nothing to scroll there.

### Behavior

- Triggered by the existing `open-recap` action (the "Create Recap" / "Recap" menu items, the `r` shortcut, the floating dock). All of these already dispatch one shared event.
- Reuses a cached/persisted digest when present; only regenerates when there are new messages since the last digest. Requires at least 2 messages.
- The digest is cached in the store and persisted to disk so it survives reload.
- The digest model/provider/backend/effort and the prompt are user-configurable from Settings → Magic Prompts ("Session Recap"), following the same null-means-default override pattern as the other magic prompts.

### Gotchas

- The chat banner sits in the `relative overflow-hidden` messages container alongside absolutely-positioned elements (label badge, search bar, fade gradient). Place it in document flow (not absolute) so it pushes the scroll area down by its height.
- The chat banner (its own ChatWindow instance) and the canvas dialog both listen for `open-recap`; guard the background/non-active surface so a single keypress doesn't trigger both.

### Intentionally NOT restored

- `SessionDigestReminder` — the auto-popup that *proactively* generated a recap when returning to a session that ran while you were away (and its `session_recap_enabled` toggle). That is a separate behavior from the on-demand "Create Recap" and is out of scope here; only the user-initiated recap is restored.

## 2. Configurable end-of-turn recap instruction

### What

Make the end-of-turn recap instruction — the system-prompt fragment that tells the assistant to terminate multi-step turns with a `## Recap` markdown block — user-editable from Settings → Magic Prompts. Treat it as an override: blank/null means use the built-in default, so improvements to the default still ship to users who haven't customized it.

### Why

Upstream Jean ships a long, opinionated recap rule injected into every session's system prompt across all backends. Some users want to shorten it, translate it, change the heading, soften the tone, or make the `### How to test` rule stricter — without rebuilding Jean. The recap is one of the most-visible "voice" knobs because the compact view extracts the `## Recap` block as the only visible summary of every turn, so customizing it has high impact for low effort. There is no upstream UI for it today.

### Scope

- The recap text is a single Option<String> override on the existing `MagicPrompts` settings object (same null-means-default pattern already used for `global_system_prompt`, `parallel_execution`, etc.).
- All four backend code paths (Claude, Codex, OpenCode, Cursor) resolve the recap through one helper that falls back to the built-in default when the override is blank.
- Settings UI lives in the existing Magic Prompts pane under the "System Prompts" section alongside Global System Prompt + Parallel Execution, with the same textarea + reset-to-default affordance.
- The compact-view recap extractor on the frontend is unchanged — it still keys off the literal `## Recap` heading, so customized text must keep that heading (the description in the UI notes this implicitly via the default value).

### Non-goals

- Per-project recap override (project-level Magic Prompts is a separate upstream feature; this is global).
- Per-backend recap text. The recap is intentionally backend-agnostic and the compact-view extractor relies on the same heading regardless.
- Removing the recap entirely. Users who want no recap can override with whitespace and live with the trim-to-default fallback, or upstream Jean would need a dedicated "disable recap" toggle (out of scope here).
- Localizing the default. Translation belongs in user overrides, not in the built-in default.

# Lessons

## Chat transcript display prefs are not Worktrees

- Compact chat, tool-call grouping, default expansion, and shell-command simplification belong in General > Chat.
- Worktrees is for worktree lifecycle (auto-pull, restore last session), not how messages render.
- Settings search keywords must follow the section that actually renders the control.



## Jean MCP must not isolate Claude onto --strict-mcp-config

- `--strict-mcp-config` makes `--mcp-config` exclusive and drops Claude.ai connectors, plugin MCPs, and `~/.claude.json` servers.
- Jean-spawned Claude should add Jean MCP on top of Claude's native set.
- `list_linear_issues` is Jean's API-key GraphQL wrapper scoped by a Jean project id, not Linear's OAuth connector. Do not advertise it unless `jean_mcp_linear_tools_enabled` is on.


## User-prompt DOM: bubble first, copy/actions last

- User messages wrap `data-message-id` around the prompt bubble **and** the labeled-actions row (Copy, Restore) underneath it.
- `lastElementChild` of that wrapper is the copy/actions row, not the bubble. Flashing or measuring "the message" via last child highlights the buttons.
- Target `[data-message-bubble]` (or the first content child). Do not assume last child is the bubble.

## Keep task tracking proportional

- The project instructions require work to be tracked in `.ai/todo.md`, but do not expand it with excessive implementation detail.
- For small follow-up fixes, add only a short checklist and result instead of a long duplicate report.
- Explain that `.ai/todo.md` is internal task tracking when the user asks why it changes.

## Normalize backend tool vocabularies at the display boundary

- Do not assume similar tools share names or parameter casing across backends.
- Capture real stream events, map exact backend names and keys to Jean's common renderer contract, and keep an explicit readable fallback for known native tools.
- Test both live-looking tool inputs and persisted inputs so reload does not reintroduce unhandled labels.

## Wire backend capability semantics end to end

- A backend flag is not supported until the frontend selects the correct setting type and every send path forwards it.
- For persistent-only MCP backends, add discovery and installers, but do not show a per-session switch that the CLI cannot honor.
- Test the exact CLI value set and the generated persistent config, not only the low-level command builder.

## Do not confuse incomplete work with upstream limits

- When the user asks for production readiness, classify each gap as either implementable in Jean or unavailable in the external backend.
- Do not call work complete while implementable checklist items remain.
- Do not use an upstream limitation to excuse adjacent Jean work that is still possible.
- State verification limits separately from implementation limits.

## Verify product migrations against the current official CLI

- Do not treat an old package registry entry as proof that a product is still the supported user path.
- Check the official product site, migration guide, installer, release manifest, and downloaded binary help before designing an integration.
- Do not rename an integration while keeping the old transport assumptions. Reclassify the backend from its current documented protocol.
- Do not install similarly named third-party packages. For Antigravity, use Google's official native installer and release manifest, not the unrelated npm package.

## Session-scoped chrome cannot live in ChatWindow useState

- `SessionChatModal` remounts `ChatWindow` with `key={currentSessionId}`. Local `useState` for banners/panels resets on every session switch.
- Keep session-scoped UI (RecapBanner, StewardPanel, similar chrome) in the chat store keyed by session id, the same way Steward already does.
- Capture the session id at request start so in-flight generation lands on the originating session if the user switches away.

## Destructive in-place actions should not ship a default chord

- Wiping the current transcript (`clear_session_context`) is easy to fat-finger.
- Leave the command in the palette and Settings; do not give it a default shortcut.
- When unbinding a shipped default, add the old chord to `MIGRATED_KEYBINDINGS` so saved prefs drop it too. Empty-string new defaults must still apply (`if (newDefault !== undefined)`).

## macOS Control is not Command in keybinding recording

- On macOS native, Command is `mod` and Control is a distinct `ctrl` token.
- Never fold `ctrlKey` into `mod` for recording or display: the Settings
  recorder would show ⌘ and Ctrl+letter would be unassignable.
- Unbound Control chords still fail to match `mod+*` (issue #615, terminals).
- macOS web keeps Control as `mod` because the browser intercepts Command.
  Do not map web Cmd-only to `ctrl` — that would save Cmd+T as a Control
  chord, and Cmd+T/L/W never reach the page. `mod+ctrl` on web is
  Control+Command; display the `ctrl` token as ⌘ there, not a second ⌃.
- `switch_mode_*` defaults are macOS Cmd+Ctrl on the `switch_model_*` keys.
  Off macOS both mods fold into `mod`, so those chords are not distinct.

## Fork resume IDs must cover every backend that can resume

- `fork_session_at_message` only used to promote Claude/Codex/Cursor/OpenCode
  pointers. Grok (and other later backends) were dropped, so the Jean fork
  showed truncated history while the next send started a blank CLI session.
- When a backend has a native fork/copy (Claude transcript file, Grok
  `_x.ai/session/fork`), use it and re-point kept runs. Sharing the source
  resume id is the degraded fallback, not the happy path.
- Adding a backend means adding it here too: last-run promotion, session
  metadata, and any CLI-side copy.

## Register live and history parsers together

- A new streaming backend needs two parser paths: the live response parser and the run-log reconstruction parser.
- Route persisted runs by the per-run backend or model prefix before using a generic fallback parser.
- Test history reload with the backend's real NDJSON format. Live streaming success does not prove that the response survives a query refresh or app reload.

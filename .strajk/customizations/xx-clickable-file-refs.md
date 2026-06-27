# Clickable file references in code

## What

When a file reference appears in chat — either as inline code (e.g. `` `src/types/preferences.ts:1088` `` or `` `src/types/preferences.ts:1088-1090` ``) or as a path inside a fenced code block (e.g. command output, `git status`, a file listing) — it becomes clickable. **Cmd/Ctrl+click opens the file in the user's preferred editor** at the right line; **Option/Alt+click opens the file's git diff** in a modal instead. Range form is accepted; only the start line is used.

## Why

Assistant messages frequently reference files by path with a line number, both inline and inside code blocks (terminal output, diffs, listings). Currently, jumping from a chat reference to the actual code — or to *what changed* — is a copy-paste exercise. One click is the whole point. The same Option+click-for-diff gesture already exists on the "edited files" badges (see `xx-edited-file-badge-diff.md`); extending it to every file reference keeps the interaction consistent.

## Scope

- Applies to **inline code** (single backticks) and to **file-looking tokens inside fenced code blocks**.
- **Inline code:** detection runs **only when the user clicks** the code — no per-render parsing — because chats can contain a lot of inline code and we don't want to pay for matching that almost always doesn't apply.
- **Fenced code blocks:** the block's text is scanned once (memoized per block) and each whitespace-delimited token that looks like a file reference is rendered as a link. Blocks are far less numerous than inline code, so a one-time scan is acceptable, and a visible link (vs. click-anywhere) is the discoverable affordance for a block of monospaced text. A fence with no language hint is still treated as a block (any multi-line code is a block; inline code is always single-line). Reconstruction preserves every space/newline verbatim, so the rendered block and its copy-button text stay byte-identical to the source. **Inside a block, opening requires Cmd/Ctrl+click** (the modifier symbol is shown in the link's tooltip); a plain click is left untouched so selecting code stays easy. Plain click-to-open would be too aggressive in a wall of monospaced text where selection is common — this mirrors editor "follow link" behavior.
- Pattern accepted: a file-shaped path (must contain a `/` or `\` separator AND a file extension) optionally followed by `:line` or `:line-line` (range trims to start line). Examples: `` `src/foo.ts` ``, `` `src/foo.ts:42` ``, `` `src/foo.ts:42-50` ``. Bare identifiers like `` `useState` `` or `` `console.log` `` are intentionally not matched. Without a line number, the file opens at the top.
- **Open-in-editor (Cmd/Ctrl+click)** routes through the existing editor-spawn machinery (`open_file_in_default_app`), so it respects the user's editor preference (Cursor / VS Code / Zed / IntelliJ / Xcode) instead of being hardcoded to one editor. Line jump is encoded per editor: `--goto path:line` for Cursor and VS Code, `path:line` positional for Zed, `--line N path` for IntelliJ and Xcode. The macOS `open -a` fallback (used when the editor's CLI isn't on PATH) silently drops the line jump — that's acceptable. Inline code keeps **plain click = open** (no modifier) since inline snippets are small and rarely selected; only fenced blocks require Cmd/Ctrl to avoid hijacking selection of a wall of monospaced text.
- **Open-diff (Option/Alt+click)** opens the file's git diff (uncommitted changes) in a single, app-root-mounted diff modal driven by a small piece of UI state, so a deeply-nested markdown link can trigger it without prop-drilling the worktree path or mounting a modal per link. Reuses the same `FileDiffModal` / `getGitDiff` machinery as the edited-file badges. If the file has no uncommitted changes the modal says so. The host modal is mounted once per window root (main + detached session window) so it works everywhere chat renders.
- Path resolution differs by action. **Open-in-editor** resolves relative paths against the **active project's** path (the original repo, not the worktree) — chat references usually point at the canonical file, and opening in the project keeps editing free of working-tree noise; falls back to the worktree path if the project path can't be found. **Open-diff** resolves against the **worktree** path, because the diff is of that working tree's uncommitted changes and the modal matches the file by stripping the worktree prefix. Absolute paths (`/...` or `C:\...`) are used as-is for both.
- Wrapping characters around the reference (backticks, single/double quotes, parens, brackets) are stripped before matching, so noisy `textContent` (e.g. rendered inline code that still contains the literal backticks) still resolves cleanly.
- Visual cue: inline code gets a pointer cursor and a subtle hover state, signalling it's interactive; inside code blocks, matched file tokens get a dotted underline (and keep the default text cursor) so they read as links without disturbing selection of the surrounding monospaced text. The link tooltip spells out both gestures (open vs. diff).

## Non-goals

- No column number support.
- No clickable behavior on plain prose paths (outside code).
- No path validation — if the file doesn't exist, that's between the editor and the OS.
- Web/non-native context: open-in-editor is a no-op (its command is native-only). The diff modal relies on the git-diff service, which is native-only too.
- Diff is **uncommitted changes only** — no branch/commit-range base (same limitation as the edited-file badges).

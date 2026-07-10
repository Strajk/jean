## 2026-06-16 - ce-code-review reviewer execution honesty

- When a review skill requires spawning/running reviewer agents, do not claim reviewers ran unless actual independent reviewer processes/subagents were executed and their outputs were captured. If only manually synthesizing, state that clearly as a manual review and do not list reviewers as executed.
- For code-review skill artifacts, distinguish selected reviewer personas from actually executed reviewer agents; final reports must not imply separate reviewers ran without evidence files/logs.

## Lesson: Jean "build" means native app build unless specified

When working in `coollabsio--jean`, do not assume a bare user request of "build" means `bun run build` (web/Vite build). In this Tauri app repo, default to the app build path or ask in prose if ambiguous:

- For a bare `rebuild` request, run `bun run tauri:build:fast` by default and verify `src-tauri/target/release-fast/bundle/macos/Jean.app`. The user now launches this `release-fast` app bundle for local iteration.
- Use `bun run tauri:build` only when the user explicitly wants the normal `target/release` app bundle; use `bun run tauri:build:release` only when the full configured release-style build is explicitly needed.
- Use `bun run build` only when the user explicitly says web/frontend/Vite build.

## Lesson: Jean local build artifacts are the app users run

When verifying default local Jean rebuilds, use the fast release bundle at `/Users/strajk/dev/coollabsio--jean/src-tauri/target/release-fast/bundle/macos/Jean.app`. Do not treat `/System/Volumes/Data/Applications/Jean.app` as the target or install/copy the app there unless the user explicitly asks for an installed-app check; a successful `release-fast` build artifact is enough for the user's normal iteration workflow.

## Lesson: Jean local TCC permissions need stable signing

When rebuilding Jean locally, preserve macOS TCC permissions by ensuring the direct app bundle is signed with the stable `Jean Local Dev` certificate, not ad-hoc `signingIdentity: "-"`. For the default fast rebuild, verify with `codesign -d -r- src-tauri/target/release-fast/bundle/macos/Jean.app`; it should contain `identifier "com.jean.desktop" and certificate leaf = H"c52407f2120310b4e81e74c47c9fae70e6576d07"`.

## Lesson: Keep related Jean keybindings in the same shortcut family

When adding a Jean keyboard shortcut, first inspect adjacent existing keybindings and choose a default that fits that family. For sidebar worktree expansion, prefer the `Cmd/Ctrl+W` family: `mod+shift+w` toggles all worktrees, so `mod+alt+w` is the better default for toggling the selected project/worktree instead of an unrelated key like `mod+shift+x`.

## Lesson: Amend the intended Jean commit, not blindly HEAD

When the user asks to "modify the original commit" in a dirty or multi-commit Jean branch, first inspect `git log --oneline` and identify the target commit by subject/SHA. If the target is not `HEAD`, do not run `git commit --amend` directly; preserve the dirty tree, patch the intended commit via rebase/cherry-pick, then restore unrelated work.

## Lesson: Keep Jean detach actions on session-level surfaces

Detached session windows are a session/navigation action, not a prompt-input action. Keep detach affordances in session-level surfaces such as the session modal/header/context menu and sidebar shift-click, and do not add a detach button to the prompt input toolbar.

## Lesson: Verify formatters/tools on the input shape that actually matters

When wiring a third-party formatter (e.g. shfmt via sh-syntax) to "make X readable", test it on the user's *real* input shape before claiming it works — not just a convenient example. shfmt only breaks command chains on `;`/newlines already in the source; it never splits `&&`/`||`/`|` chains and has no line-width wrapping (mvdan/sh discussion #992). Real agent one-liners are overwhelmingly `&&`/pipe-chained, so a `;`-only demo gave a false positive and the feature did nothing useful in practice. Fix was a quote/paren/backtick-aware pre-pass that inserts newlines after top-level `&&`/`||`/`|&`/`|` before handing the string to shfmt (with `binaryNextLine: false` for the clean trailing-operator style). Lesson: pick the verification case that would fail, not the one that passes.

## Lesson: Avoid redundant detached-window chrome

When a detached Jean window already has a structured native title like `Jean · Project · Session`, do not add a second sticky in-content header repeating session/project/path details. Keep full worktree paths in state/URLs for routing, but avoid persistent chrome for them unless the user explicitly asks.

## Lesson: Default autonomous cron reports to execution mode yolo

When creating Jean project crons that are expected to inspect files, run scripts, query databases, or fetch live data, set `execution_mode: yolo` explicitly in the cron YAML unless the user asks for a planning-only dry run. The scheduler defaults missing `execution_mode` to `plan`, which produces plan-mode sessions that may brief what to do instead of executing the checks.

## Lesson: Go-WASM (wasm_exec) pollutes globalThis.process and breaks shiki

sh-syntax bundles Go's `wasm_exec` shim, which in a browser/WebView (where `process` is undefined) installs a minimal `globalThis.process` stub WITHOUT an `env` field. shiki's tokenizer (`@shikijs/vscode-textmate`) reads `process.env.VSCODE_TEXTMATE_DEBUG` behind only a `typeof process !== 'undefined'` guard, so once sh-syntax loads, ALL syntax highlighting throws `Cannot read properties of undefined (reading 'VSCODE_TEXTMATE_DEBUG')` app-wide. Fix: after importing sh-syntax, backfill `globalThis.process.env ??= {}` (leave the rest of the Go stub intact — its `process.hrtime` is only used in a `performance` fallback the browser skips). General lesson: any Go-compiled WASM dep can clobber shared globals (`process`, `fs`, `crypto`, `performance`); when two WASM libs coexist, test them TOGETHER in a real browser, not just individually — each passed alone here while the combination was broken.

## Lesson: Detached Jean windows need local hosts for global shell affordances

When moving Jean chat into a detached window that bypasses `MainWindow`, audit global shell affordances such as keybindings, overlays, and retained hosts. If a feature is mounted/listened from `MainWindow` (for example Scratchpad Cmd+J), add an explicit detached-window host/listener or document that it is intentionally unavailable.

## Lesson: Detach affordances belong in every session finder

When adding a Jean session action such as detaching, audit both persistent navigation surfaces and transient find/switcher surfaces. Session search/find modals like Cmd/Ctrl+P and Cmd/Ctrl+Shift+F must offer the same native-only detach path without navigating or focusing the main window; otherwise users can discover a session but still have to leave the finder to detach it.

## Lesson: Finish after verification instead of stalling

When a Jean implementation has already passed the requested checks, do a quick current-state audit and either report completion or continue with a specific missing item; do not leave the user waiting at a completed-but-unreported stopping point.

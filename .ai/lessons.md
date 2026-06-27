## 2026-06-16 - ce-code-review reviewer execution honesty

- When a review skill requires spawning/running reviewer agents, do not claim reviewers ran unless actual independent reviewer processes/subagents were executed and their outputs were captured. If only manually synthesizing, state that clearly as a manual review and do not list reviewers as executed.
- For code-review skill artifacts, distinguish selected reviewer personas from actually executed reviewer agents; final reports must not imply separate reviewers ran without evidence files/logs.

## Lesson: Jean "build" means native app build unless specified

When working in `coollabsio--jean`, do not assume a bare user request of "build" means `bun run build` (web/Vite build). In this Tauri app repo, default to the app build path or ask in prose if ambiguous:

- Prefer `bun run tauri:build:fast` for a quick native macOS build smoke test.
- Use `bun run tauri:build` for the normal local signed release `.app` build; use `bun run tauri:build:release` only when the full configured release-style build is explicitly needed.
- Use `bun run build` only when the user explicitly says web/frontend/Vite build.

## Lesson: Jean local build artifacts are the app users run

When verifying local Jean builds, use the release bundle at `/Users/strajk/dev/coollabsio--jean/src-tauri/target/release/bundle/macos/Jean.app`. Do not treat `/System/Volumes/Data/Applications/Jean.app` as the target or install/copy the app there unless the user explicitly asks for an installed-app check; a successful build artifact is enough for the user's normal workflow.

## Lesson: Jean local TCC permissions need stable signing

When rebuilding Jean locally, preserve macOS TCC permissions by ensuring the direct release bundle is signed with the stable `Jean Local Dev` certificate, not ad-hoc `signingIdentity: "-"`. Verify with `codesign -d -r- src-tauri/target/release/bundle/macos/Jean.app`; it should contain `identifier "com.jean.desktop" and certificate leaf = H"c52407f2120310b4e81e74c47c9fae70e6576d07"`.

## Lesson: Keep related Jean keybindings in the same shortcut family

When adding a Jean keyboard shortcut, first inspect adjacent existing keybindings and choose a default that fits that family. For sidebar worktree expansion, prefer the `Cmd/Ctrl+W` family: `mod+shift+w` toggles all worktrees, so `mod+alt+w` is the better default for toggling the selected project/worktree instead of an unrelated key like `mod+shift+x`.

## Lesson: Default autonomous cron reports to execution mode yolo

When creating Jean project crons that are expected to inspect files, run scripts, query databases, or fetch live data, set `execution_mode: yolo` explicitly in the cron YAML unless the user asks for a planning-only dry run. The scheduler defaults missing `execution_mode` to `plan`, which produces plan-mode sessions that may brief what to do instead of executing the checks.


## 2026-06-16 - ce-code-review reviewer execution honesty

- When a review skill requires spawning/running reviewer agents, do not claim reviewers ran unless actual independent reviewer processes/subagents were executed and their outputs were captured. If only manually synthesizing, state that clearly as a manual review and do not list reviewers as executed.
- For code-review skill artifacts, distinguish selected reviewer personas from actually executed reviewer agents; final reports must not imply separate reviewers ran without evidence files/logs.

## Lesson: Jean "build" means native app build unless specified

When working in `coollabsio--jean`, do not assume a bare user request of "build" means `bun run build` (web/Vite build). In this Tauri app repo, default to the app build path or ask in prose if ambiguous:

- Prefer `bun run tauri:build:fast` for a quick native macOS build smoke test.
- Use `bun run tauri:build` when the user wants the full configured Tauri build.
- Use `bun run build` only when the user explicitly says web/frontend/Vite build.

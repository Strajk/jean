# Local build datetime in title bar

## What

In the window title bar (right side, where the app version `v0.1.56` is shown),
local builds show the **build datetime** instead of the version-release link.

- Local (developer) builds: show a compact build date+time (e.g. `Jun 24 20:01`).
  Hovering reveals a tooltip with the full timestamp, the package version, and the
  short git sha.
- Official (CI) builds: unchanged — keep showing `v<version>` linking to the
  matching GitHub release.

## Why

Local rebuilds all carry the same package version (e.g. `0.1.56`), so the version
string can't tell whether a running window reflects the latest local build or a
stale one left open from an earlier build. A build datetime answers that at a
glance — the single most common "is this the build I just made?" question during
iterative local development. The release-tag link is meaningless locally (no such
tag exists), so it's replaced rather than augmented.

"Local" is detected as "not built in CI" (CI sets `CI=true`); the flag is baked in
at build time alongside the already-existing build metadata (git sha, build
timestamp).

## Note for re-implementation

The frontend build pipeline historically had a **stale compiled `vite.config.js`**
checked in next to `vite.config.ts`. Vite resolves `.js` before `.ts`, so that
artifact silently shadowed any change made to `vite.config.ts` (build-time
constants never updated). This customization required removing those tracked
compiled artifacts (`vite.config.js`, `vite.config.d.ts`) and gitignoring them so
the TypeScript config is authoritative. If a fresh build ignores `vite.config.ts`
edits, check for a shadowing compiled config first.

## Non-goals

- No change to how official/CI release builds present the version.
- Not a general build-info panel; this is the single title-bar affordance only.

# Build Performance (Local)

The default `[profile.release]` in `src-tauri/Cargo.toml` is tuned for distribution: `lto = true`, `codegen-units = 1`, `opt-level = "s"`, `strip = true`. That is correct for shipped binaries, but a clean local `tauri build` takes ~3 minutes on an M-series Mac.

For local iteration (testing release behavior without shipping it), use the `release-fast` profile and sccache.

## release-fast profile

Defined in `src-tauri/Cargo.toml`:

```toml
[profile.release-fast]
inherits = "release"
codegen-units = 16
lto = "thin"
opt-level = 2
strip = "debuginfo"
incremental = true
```

Run the normal local release build via:

```bash
bun run tauri:build
```

This creates the app bundle the user normally runs directly:

```text
src-tauri/target/release/bundle/macos/Jean.app
```

For faster iteration, run:

```bash
bun run tauri:build:fast
```

Local macOS build scripts intentionally use `--bundles app` and a config override with `createUpdaterArtifacts: false` and `macOS.signingIdentity: "Jean Local Dev"`. This keeps the bundle signed with the stable local certificate so macOS TCC permissions, such as Downloads/Desktop/Documents folder access, survive rebuilds. It also skips DMG packaging and updater signing, because the user runs the built `.app` directly rather than installing it.

Use `bun run tauri:build:release` for the full configured release-style Tauri build.

- `--bundles app` produces only the `.app` bundle and saves the DMG packaging step.
- `--config '{...}'` disables `createUpdaterArtifacts` for local builds, so they don't fail on missing `TAURI_SIGNING_PRIVATE_KEY`. Updater bundles only matter for shipped releases.
- `macOS.signingIdentity: "Jean Local Dev"` avoids ad-hoc signing (`signingIdentity: "-"`), whose changing cdhash makes macOS treat every rebuild as a new app for TCC permissions.
- Everything after `--` is forwarded to `cargo build`. The Tauri CLI doesn't expose `--profile` natively.

Tradeoff: the `release-fast` binary is ~10–20% larger and slightly slower than `[profile.release]`. Use it for quick local testing only — `bun run tauri:build` keeps using `[profile.release]`. CI and release workflows call the Tauri CLI directly or use release-specific scripts.

## sccache

`sccache` caches rustc output across cleans, branch switches, and dependency rebuilds. Big win on second+ build after `cargo clean`.

### Install

```bash
# macOS
brew install sccache

# Linux
cargo install sccache --locked
# or use your distro package
```

### Configure

Create `src-tauri/.cargo/config.toml` (gitignored — each dev configures locally because the binary path is machine-specific):

```toml
[build]
rustc-wrapper = "/opt/homebrew/bin/sccache"   # macOS Apple Silicon
# rustc-wrapper = "/usr/local/bin/sccache"    # macOS Intel / older Linux
# rustc-wrapper = "/home/<you>/.cargo/bin/sccache"  # Linux cargo-installed
```

Use `which sccache` to find your path.

### Verify

```bash
sccache --show-stats
```

After a build, look for non-zero "Compile requests executed" / "Cache hits". The cache lives at `~/Library/Caches/Mozilla.sccache` (macOS) or `~/.cache/sccache` (Linux).

## Why no mold/sold linker?

`mold` does not support macOS targets. `sold` (its macOS fork) is fragile to set up and the default `ld-prime` linker shipped with Xcode 15+ is already fast. Linker time is not the bottleneck on macOS for this codebase.

## Single-architecture macOS builds

`bun run tauri:build:macos` uses `--target universal-apple-darwin`, which compiles the entire crate twice (arm64 + x86_64) and `lipo`s the binaries. For local testing on an M-series Mac, omit the target — `bun run tauri:build:fast` builds host-only and roughly halves Rust compile time.

## Expected results

| Scenario                          | Before |   After |
| --------------------------------- | -----: | ------: |
| Cold build (`cargo clean` first)  | ~3m09s | ~60–90s |
| Incremental (touch one Rust file) | ~3m09s | ~20–45s |
| Sccache hit (after branch switch) | ~3m09s | ~30–60s |

Numbers are approximate and depend on Mac model, dependency state, and sccache warmth.

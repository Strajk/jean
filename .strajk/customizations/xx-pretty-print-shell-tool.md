# Pretty-print shell commands in expanded tool view

## What

When a shell/Bash tool call is expanded in chat, its command is made readable in
two ways: it is reformatted (`;`-chained commands and `&&`/`||`/`|` pipelines
split onto their own lines, bodies indented) and rendered with bash syntax
highlighting using the user's configured syntax theme. The collapsed one-line
summary is untouched — only the expanded view is affected.

Highlighting is the universal lever: it makes *every* command more scannable —
including ones that cannot be safely reformatted (e.g. a remote script passed as
a quoted `ssh '...'` / `bash -c '...'` argument, where reformatting the inner
string would change what is sent to the remote host). It never changes a byte of
the command.

## Why

Agents (especially when driving shell tools) emit dense one-liners that chain
many commands with `;` and pipe through long `sed`/`awk`/`grep` filters. Read as
a single wrapped line this is nearly impossible to parse. The expanded view is
exactly where the user goes to actually read what ran, so that's where the
command should be legible.

## Scope

- Reformatting uses a real shell formatter (shfmt, via the mvdan/sh engine
  compiled to WASM) so the output is a faithful, correctly-parsed reformat — not
  a naive split on `;` that would break semicolons inside quotes/subshells.
- Formatting happens **lazily and only on expand**: the formatter engine is only
  loaded the first time a shell tool is actually expanded, and results are cached
  so re-expanding the same command is free.
- It is **async and non-blocking**: the raw command renders immediately and is
  upgraded to the formatted version once ready, so there's never an empty flash.
- **Fail-safe**: if formatting fails for any reason (the "command" isn't valid
  shell — e.g. a wrapper already stripped, a pasted snippet, or a non-shell
  payload), the exact raw command is shown unchanged. A readability nicety must
  never hide or alter what the agent actually ran.
- Applies in both the full and compact/sub-item expanded tool renderings, and
  inherits the surrounding text size/color so it looks native in each.

## Non-goals

- No reformatting of the collapsed one-line summary (truncation there is fine).
- No wrapping of a single very long command with many flags onto multiple lines —
  the formatter only restructures chaining/pipelines/blocks, not argument lists.
- No user-facing toggle; formatting is always applied on expand (with the
  fail-safe fallback above). Add one only if it proves noisy in practice.

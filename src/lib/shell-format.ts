import { getProcessor } from 'sh-syntax'
// Vite loads the bundled mvdan/sh WASM blob; `?init` returns an instantiate
// function matching sh-syntax's GetWebAssemblyInstance contract.
import initWasm from 'sh-syntax/main.wasm?init'

// sh-syntax bundles Go's `wasm_exec` shim, which (in environments where
// `process` is otherwise undefined, like the Tauri WebView) installs a minimal
// `globalThis.process` stub WITHOUT an `env` field. shiki's tokenizer
// (@shikijs/vscode-textmate) then reads `process.env.VSCODE_TEXTMATE_DEBUG`
// behind only a `typeof process !== 'undefined'` guard and throws — which would
// break ALL syntax highlighting app-wide as soon as a single shell command is
// formatted. Backfilling `process.env` keeps that access safe. This runs after
// the sh-syntax import above, so wasm_exec has already installed its stub; we
// only add the missing field and leave the rest of the stub intact.
{
  const g = globalThis as unknown as { process?: { env?: Record<string, string> } }
  g.process ??= {}
  g.process.env ??= {}
}

// Lazily instantiate once. The WASM blob is ~770KB, so we only pay for it the
// first time a shell command is actually expanded, then reuse the processor.
let processor: ReturnType<typeof getProcessor> | undefined
function getProc() {
  processor ??= getProcessor(initWasm)
  return processor
}

// Re-expanding the same tool call shouldn't re-run the formatter. Commands are
// short and bounded by chat history, so an unbounded Map is acceptable here.
const cache = new Map<string, string>()

/**
 * Insert a newline after each *top-level* `&&`, `||`, `|&`, and `|` operator.
 *
 * shfmt only breaks command chains where the source already has newlines (or
 * `;`) — it never splits `&&`/`||`/`|` chains on its own, and has no
 * line-width wrapping. But those operators are exactly how agents chain dense
 * one-liners, so we pre-break them and let shfmt normalize the indentation.
 *
 * The scan is quote-, backtick-, and paren-aware so we only break operators at
 * the real command level — never inside `'...'`, `"..."`, backticks, or
 * `$(...)`/subshells (where a newline would be wrong or meaningless). Worst
 * case, an imperfect break produces shell that shfmt can't parse, which the
 * caller turns into a safe fallback to the original command.
 */
export function preBreakShellOperators(command: string): string {
  let out = ''
  let quote: "'" | '"' | null = null
  let backtick = false
  let depth = 0 // `(` / `$(` nesting
  let prevNonSpace = ''

  // Drop the whitespace that follows a freshly-inserted operator break so the
  // continuation line starts clean (`&&\nb`, not `&&\n b`); shfmt re-indents.
  const skipTrailingSpaces = (from: number) => {
    let j = from
    while (j + 1 < command.length && /[ \t]/.test(command.charAt(j + 1))) j++
    return j
  }

  for (let i = 0; i < command.length; i++) {
    const c = command.charAt(i)
    const next: string | undefined = command[i + 1]

    if (quote === "'") {
      out += c
      if (c === "'") quote = null
      continue
    }
    if (quote === '"') {
      // Backslash escapes the next char inside double quotes.
      if (c === '\\' && next !== undefined) {
        out += c + next
        i++
        continue
      }
      out += c
      if (c === '"') quote = null
      continue
    }

    if (c === '\\' && next !== undefined) {
      out += c + next
      i++
      prevNonSpace = '\\'
      continue
    }
    if (c === "'") {
      quote = "'"
      out += c
      prevNonSpace = c
      continue
    }
    if (c === '"') {
      quote = '"'
      out += c
      prevNonSpace = c
      continue
    }
    if (c === '`') {
      backtick = !backtick
      out += c
      prevNonSpace = c
      continue
    }
    if (!backtick && c === '(') {
      depth++
      out += c
      prevNonSpace = c
      continue
    }
    if (!backtick && c === ')') {
      if (depth > 0) depth--
      out += c
      prevNonSpace = c
      continue
    }

    const breakable = !backtick && depth === 0
    if (breakable && c === '&' && next === '&') {
      out += '&&\n'
      i = skipTrailingSpaces(i + 1)
      prevNonSpace = '&'
      continue
    }
    if (breakable && c === '|' && next === '|') {
      out += '||\n'
      i = skipTrailingSpaces(i + 1)
      prevNonSpace = '|'
      continue
    }
    if (breakable && c === '|' && next === '&') {
      out += '|&\n'
      i = skipTrailingSpaces(i + 1)
      prevNonSpace = '|'
      continue
    }
    // Single `|` pipe, but not the `>|` force-clobber redirect operator.
    if (breakable && c === '|' && prevNonSpace !== '>') {
      out += '|\n'
      i = skipTrailingSpaces(i)
      prevNonSpace = '|'
      continue
    }

    out += c
    if (!/\s/.test(c)) prevNonSpace = c
  }

  return out
}

/**
 * Pretty-print a shell command with shfmt (mvdan/sh compiled to WASM).
 *
 * Splits `;`-chained commands (shfmt) and `&&`/`||`/`|` pipelines
 * (`preBreakShellOperators` + shfmt) onto separate lines — the main
 * readability win for the dense one-liners agents tend to emit.
 *
 * Falls back to the original string on any failure: tool "commands" aren't
 * guaranteed to be valid bash (Codex shell wrappers, pasted snippets, or
 * non-shell payloads), and a readability nicety must never hide or mangle the
 * real command the agent ran.
 */
export async function formatShellCommand(command: string): Promise<string> {
  const cached = cache.get(command)
  if (cached !== undefined) return cached

  let result: string
  try {
    const prepared = preBreakShellOperators(command)
    const formatted = await getProc()(prepared, {
      print: true,
      indent: 2,
      // Keep binary operators at the end of the line (`cmd &&`) rather than the
      // noisier backslash-continuation style.
      binaryNextLine: false,
      keepComments: true,
    })
    // shfmt always appends a trailing newline; drop it so the <pre> doesn't
    // render a dangling blank line.
    result = formatted.replace(/\n$/, '')
  } catch {
    result = command
  }

  cache.set(command, result)
  return result
}

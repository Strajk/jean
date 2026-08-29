// ============================================================================
// [STRAJK FORK] Ephemeral preset prompts — loaded from the sibling .md files.
// ============================================================================
//
// The presets used to be inline string literals in `ephemeral-store.ts`, which
// quietly discouraged writing anything longer than one sentence: every newline
// meant re-wrapping a template literal. Keeping each preset in its own markdown
// file makes multi-paragraph prompts (with examples, lists, emphasis) pleasant
// to edit, and adding a preset is "drop a file in this folder".
//
// These are bundled at BUILD time via `import.meta.glob` — a new .md needs a
// rebuild to show up. That's deliberate: presets are curated code, not user
// data, so they ship with the app and need no runtime disk access.
//
// File format — a minimal frontmatter block, then the prompt body:
//
//   ---
//   label: Red team
//   hint: Argue the strongest case against this approach
//   ---
//
//   You are a skeptical senior reviewer who thinks this approach is wrong.
//
// Ordering follows the filename, hence the `NN-` prefixes: the menu order is
// curated (broadest/most-used first), not alphabetical by label.

export interface EphemeralPreset {
  /** Menu row title. */
  label: string
  /** One-line subtitle under the label. */
  hint: string
  /** What actually gets sent to Grok. */
  prompt: string
}

/**
 * Parse one preset file. Deliberately strict: a malformed preset throws at
 * import time (so it fails the build and the test suite) rather than rendering
 * a silently blank row in the ⚡ menu, which is much harder to notice.
 *
 * Only two flat string keys are supported, so this stays a hand-rolled parser
 * instead of pulling in a YAML/frontmatter dependency.
 */
function parsePreset(source: string, path: string): EphemeralPreset {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(source.trim())
  if (!match) {
    throw new Error(
      `Ephemeral preset ${path} is missing its \`---\` frontmatter block.`
    )
  }

  const [, frontmatter = '', body = ''] = match
  const fields: Record<string, string> = {}
  for (const line of frontmatter.split(/\r?\n/)) {
    if (!line.trim()) continue
    const separator = line.indexOf(':')
    if (separator === -1) {
      throw new Error(
        `Ephemeral preset ${path} has a frontmatter line without a colon: ${line}`
      )
    }
    fields[line.slice(0, separator).trim()] = line.slice(separator + 1).trim()
  }

  const label = fields.label
  const hint = fields.hint
  const prompt = body.trim()
  if (!label || !hint || !prompt) {
    throw new Error(
      `Ephemeral preset ${path} needs a non-empty \`label\`, \`hint\`, and body.`
    )
  }

  return { label, hint, prompt }
}

const sources = import.meta.glob('./*.md', {
  query: '?raw',
  eager: true,
  import: 'default',
}) as Record<string, string>

/**
 * Curated preset prompts, surfaced when the composer is empty and the user
 * clicks the ⚡ button. These lean into what ephemeral runs are uniquely good
 * at: blunt critique, alternative approaches, and meta-questions you'd rather
 * NOT commit to the linear thread — reasoned over the conversation so far.
 */
export const EPHEMERAL_PRESETS: EphemeralPreset[] = Object.entries(sources)
  .sort(([a], [b]) => (a < b ? -1 : 1)) // `NN-` filename prefix drives menu order
  .map(([path, source]) => parsePreset(source, path))

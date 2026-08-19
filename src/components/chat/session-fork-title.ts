/**
 * [STRAJK FORK] Collapse a fork's title when it still starts with the parent's
 * name, so adjacent rows read as a family instead of two clones.
 *
 * "Camilla Verza check-in (fork)" next to "Camilla Verza check-in" → "↳ fork".
 * After auto-rename, "Camilla Verza check-in — Slack link" → "↳ Slack link".
 * No parent in the current list (archived / other worktree) → full name.
 */

export interface ForkAwareSessionName {
  /** What to render in the list/tab. Includes the ↳ marker when collapsed. */
  label: string
  /** Always the stored session name — tooltips, rename, a11y. */
  fullName: string
  collapsed: boolean
}

const LEADING_SEPARATOR = /^[\s]*[-:–—·|/]+[\s]*/
const SURROUNDING_PARENS = /^\((.*)\)$/

function untitled(name: string | undefined | null): string {
  const trimmed = name?.trim() ?? ''
  return trimmed || 'Untitled'
}

/**
 * True when `fullName` continues the parent title rather than merely sharing
 * a prefix ("Foo" vs "Football").
 */
function isParentPrefixed(fullName: string, parentName: string): boolean {
  if (!fullName.startsWith(parentName)) return false
  const rest = fullName.slice(parentName.length)
  if (rest.length === 0) return true
  return /^[\s:–—\-·|/()]/.test(rest)
}

export function collapsedForkDisplayName(
  name: string | undefined | null,
  parentName: string | undefined | null
): ForkAwareSessionName {
  const fullName = untitled(name)
  const parent = parentName?.trim() ?? ''
  if (!parent || !isParentPrefixed(fullName, parent)) {
    return { label: fullName, fullName, collapsed: false }
  }

  let rest = fullName.slice(parent.length)
  rest = rest.replace(LEADING_SEPARATOR, '').trim()
  const wrapped = rest.match(SURROUNDING_PARENS)
  if (wrapped?.[1] != null) {
    rest = wrapped[1].trim()
  }
  if (!rest) rest = 'fork'

  return { label: `↳ ${rest}`, fullName, collapsed: true }
}

/** Look up the parent title from the sessions currently in this list. */
export function parentNameInList(
  forkedFromSessionId: string | undefined | null,
  sessions: readonly { id: string; name: string }[]
): string | undefined {
  if (!forkedFromSessionId) return undefined
  return sessions.find(session => session.id === forkedFromSessionId)?.name
}

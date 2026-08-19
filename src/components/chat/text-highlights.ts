import type { TextHighlight } from '@/types/chat'

/** CSS Custom Highlight registry name for regular (yellow) annotations. */
export const USER_HIGHLIGHT_NAME = 'user-highlight'
/** CSS Custom Highlight registry name for ask-thread (blue) anchors. */
export const ASK_HIGHLIGHT_NAME = 'user-highlight-ask'
/** CSS Custom Highlight registry name for fork-with-selected (teal) origins. */
export const FORK_HIGHLIGHT_NAME = 'user-highlight-fork'

export const USER_HIGHLIGHT_REGISTRIES = [
  USER_HIGHLIGHT_NAME,
  ASK_HIGHLIGHT_NAME,
  FORK_HIGHLIGHT_NAME,
] as const

/**
 * Ask marks are blue. Prefer the persisted `kind`, and fall back to a live
 * thread mapping so older ask-created highlights (no `kind` field) still
 * paint correctly after hydrate.
 */
export function isAskHighlight(
  highlight: TextHighlight,
  threadByHighlight: Record<string, string> = {}
): boolean {
  return highlight.kind === 'ask' || Boolean(threadByHighlight[highlight.id])
}

export function highlightRegistryName(
  highlight: TextHighlight,
  threadByHighlight: Record<string, string> = {}
): (typeof USER_HIGHLIGHT_REGISTRIES)[number] {
  if (highlight.kind === 'fork') return FORK_HIGHLIGHT_NAME
  return isAskHighlight(highlight, threadByHighlight)
    ? ASK_HIGHLIGHT_NAME
    : USER_HIGHLIGHT_NAME
}

/** Walk every painted user-highlight range (yellow + blue + teal). */
export function forEachPaintedHighlightRange(
  fn: (range: Range) => boolean | undefined
): void {
  if (!CSS.highlights) return
  for (const name of USER_HIGHLIGHT_REGISTRIES) {
    const highlight = CSS.highlights.get(name)
    if (!highlight) continue
    for (const abstractRange of highlight) {
      if (!(abstractRange instanceof Range)) continue
      if (fn(abstractRange) === true) return
    }
  }
}

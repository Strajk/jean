import type { SessionCardData } from './session-card-utils'
import { sortCardsPreservingRelativeOrderWithForks } from './session-fork-order'

export function sortSessionCardsForTabs(
  cards: SessionCardData[]
): SessionCardData[] {
  // Upstream (206dcf02) made tabs recency-ordered: Code Review first, then
  // most-recently-updated. It also deleted STATUS_PRIORITY and manual `order`.
  const prelim = [...cards].sort((a, b) => {
    const aIsCodeReview = a.session.name.startsWith('Code Review')
    const bIsCodeReview = b.session.name.startsWith('Code Review')
    if (aIsCodeReview !== bIsCodeReview) return aIsCodeReview ? -1 : 1

    if (a.session.updated_at !== b.session.updated_at) {
      return b.session.updated_at - a.session.updated_at
    }
    return b.session.created_at - a.session.created_at
  })

  // [STRAJK FORK] Cluster forks immediately after their parent. Applied to the
  // whole recency-sorted list, not per status bucket: recency-ordered rows are
  // not contiguous by status, and the order-based fork helper would undo
  // upstream's recency. This helper preserves the relative order of roots, so
  // recency survives. See session-fork-order.ts / xx-fork-session.md.
  return sortCardsPreservingRelativeOrderWithForks(prelim)
}

/**
 * Resolve which session ChatWindow should mount in SessionChatModal.
 *
 * When the sessions query is transiently empty (invalidate after send, web
 * reconnect), keep the store's active session so ChatWindow is not unmounted —
 * unmounting blanks the modal and shows FloatingDock instead of chat input.
 */
export function resolveModalSessionId(
  activeSessionId: string | undefined,
  sessionIds: readonly string[]
): string | null {
  if (
    activeSessionId &&
    (sessionIds.length === 0 || sessionIds.includes(activeSessionId))
  ) {
    return activeSessionId
  }
  return sessionIds[0] ?? null
}

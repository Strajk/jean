import type { SessionCardData } from './session-card-utils'
import { sortSessionCardsByCreatedAtWithForks } from './session-fork-order'

/**
 * The single session ordering rule for every surface: creation date ascending,
 * with each fork immediately after its parent.
 *
 * [STRAJK FORK] Deliberately NOT upstream's behaviour. Upstream (206dcf02)
 * orders tabs by `updated_at` descending with Code Review pinned first, which
 * means a session physically moves the moment a run finishes or a terminal turn
 * completes. That makes position meaningless: you cannot build muscle memory
 * for "the third tab", and prev/next navigation lands somewhere else depending
 * on what finished while you were reading. Creation order never moves.
 *
 * Surfacing finished/actionable work is the job of other UI — status dots,
 * unread tinting, the notification centre, the unread-sessions palette — not of
 * the ordering. Ordering's job is to be predictable.
 *
 * Do not reintroduce recency, status priority, or manual `order` here on a
 * future upstream sync. See .strajk/customizations/xx-session-order.md.
 */
export function sortSessionCardsForTabs(
  cards: SessionCardData[]
): SessionCardData[] {
  return sortSessionCardsByCreatedAtWithForks(cards)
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

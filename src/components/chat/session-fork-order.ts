import type { Session } from '@/types/chat'
import type { SessionCardData } from './session-card-utils'

/**
 * [STRAJK FORK] Cluster forked sessions immediately after their parent.
 *
 * `forked_from_session_id` is persisted on fork (see fork_session_at_message).
 * List UIs that would otherwise sort purely by created_at / order put the
 * newest session at the bottom; adjacency sort keeps the genealogy readable
 * without rewriting `order` or inventing timestamps.
 *
 * Rules:
 * - Base (non-fork, or parent missing from this list) items keep the base
 *   comparator order among themselves.
 * - Each item's direct forks follow it immediately, siblings ordered by the
 *   same base comparator (usually created_at, so multi-forks stay chronological).
 * - Fork-of-fork nests under its immediate parent (DFS preorder).
 * - Cycles / self-parent fall back to treating the node as a root.
 * - Items whose parent is outside the current list (archived, other worktree,
 *   filtered out by status group) behave as roots.
 *
 * See `.strajk/customizations/xx-fork-session.md`.
 */
export function sortWithForkAdjacency<T>(
  items: readonly T[],
  getId: (item: T) => string,
  getParentId: (item: T) => string | undefined | null,
  compareBase: (a: T, b: T) => number
): T[] {
  if (items.length <= 1) return [...items]

  const byId = new Map<string, T>()
  for (const item of items) {
    byId.set(getId(item), item)
  }

  const children = new Map<string, T[]>()
  const roots: T[] = []

  for (const item of items) {
    const id = getId(item)
    const parentId = getParentId(item)
    // Parent must be in this list and not self; otherwise treat as root so a
    // filtered/archived parent doesn't hide the fork at the bottom forever.
    if (parentId && parentId !== id && byId.has(parentId)) {
      const siblings = children.get(parentId)
      if (siblings) {
        siblings.push(item)
      } else {
        children.set(parentId, [item])
      }
    } else {
      roots.push(item)
    }
  }

  roots.sort(compareBase)
  for (const siblings of children.values()) {
    siblings.sort(compareBase)
  }

  const result: T[] = []
  const visited = new Set<string>()

  const visit = (item: T) => {
    const id = getId(item)
    if (visited.has(id)) return
    visited.add(id)
    result.push(item)
    const kids = children.get(id)
    if (!kids) return
    for (const child of kids) {
      visit(child)
    }
  }

  for (const root of roots) {
    visit(root)
  }
  // Safety: anything missed (shouldn't happen) appends in base order.
  if (result.length < items.length) {
    const missed = items.filter(item => !visited.has(getId(item)))
    missed.sort(compareBase)
    for (const item of missed) {
      visit(item)
    }
  }

  return result
}

/** created_at ascending, then id for stability. */
export function compareSessionCreatedAt(a: Session, b: Session): number {
  if (a.created_at !== b.created_at) return a.created_at - b.created_at
  return a.id.localeCompare(b.id)
}

/** Manual order ascending, then created_at, then id. */
export function compareSessionOrder(a: Session, b: Session): number {
  if (a.order !== b.order) return a.order - b.order
  if (a.created_at !== b.created_at) return a.created_at - b.created_at
  return a.id.localeCompare(b.id)
}

export function sortSessionsByCreatedAtWithForks(
  sessions: readonly Session[]
): Session[] {
  return sortWithForkAdjacency(
    sessions,
    s => s.id,
    s => s.forked_from_session_id,
    compareSessionCreatedAt
  )
}

export function sortSessionCardsByCreatedAtWithForks(
  cards: readonly SessionCardData[]
): SessionCardData[] {
  return sortWithForkAdjacency(
    cards,
    c => c.session.id,
    c => c.session.forked_from_session_id,
    (a, b) => compareSessionCreatedAt(a.session, b.session)
  )
}

export function sortSessionCardsByOrderWithForks(
  cards: readonly SessionCardData[]
): SessionCardData[] {
  return sortWithForkAdjacency(
    cards,
    c => c.session.id,
    c => c.session.forked_from_session_id,
    (a, b) => compareSessionOrder(a.session, b.session)
  )
}

/**
 * Cluster forks after parents while preserving the input relative order of
 * roots. Used after status-group specific sorts (reverse for inProgress,
 * chronological for review) so those base orders stay intact among non-forks.
 */
export function sortCardsPreservingRelativeOrderWithForks(
  cards: readonly SessionCardData[]
): SessionCardData[] {
  const indexById = new Map(cards.map((c, i) => [c.session.id, i]))
  return sortWithForkAdjacency(
    cards,
    c => c.session.id,
    c => c.session.forked_from_session_id,
    (a, b) =>
      (indexById.get(a.session.id) ?? 0) - (indexById.get(b.session.id) ?? 0)
  )
}

/**
 * Insert `newSession` into a sessions array immediately after its parent
 * (or at the end if parent is missing). Used for optimistic cache updates
 * so the list doesn't flash the fork at the bottom before invalidate settles.
 */
export function insertSessionAfterForkParent(
  sessions: readonly Session[],
  newSession: Session
): Session[] {
  const parentId = newSession.forked_from_session_id
  if (!parentId) {
    return [...sessions, newSession]
  }
  const parentIndex = sessions.findIndex(s => s.id === parentId)
  if (parentIndex === -1) {
    return [...sessions, newSession]
  }
  // Place after the parent's current fork cluster (siblings already after parent).
  let insertAt = parentIndex + 1
  while (insertAt < sessions.length) {
    const s = sessions[insertAt]
    if (!s) break
    // Walk descendants of parent: anything whose parent chain includes parentId
    // should stay before a newly appended sibling. Cheap check: direct child or
    // nested fork whose forked_from is already in the cluster we just passed.
    const isDirectChild = s.forked_from_session_id === parentId
    const isNestedUnderCluster =
      s.forked_from_session_id != null &&
      sessions
        .slice(parentIndex + 1, insertAt)
        .some(prev => prev.id === s.forked_from_session_id)
    if (isDirectChild || isNestedUnderCluster) {
      insertAt += 1
      continue
    }
    break
  }
  const next = [...sessions]
  next.splice(insertAt, 0, newSession)
  return next
}

/**
 * Put a restored parent back into a live session list immediately before its
 * first child. Used by "Open original session" so `resolveModalSessionId`
 * sees the parent id before we activate it.
 */
export function insertRestoredParentSession(
  sessions: readonly Session[],
  restored: Session
): Session[] {
  if (sessions.some(s => s.id === restored.id)) return [...sessions]
  const firstChild = sessions.findIndex(
    s => s.forked_from_session_id === restored.id
  )
  if (firstChild === -1) return [restored, ...sessions]
  const next = [...sessions]
  next.splice(firstChild, 0, restored)
  return next
}

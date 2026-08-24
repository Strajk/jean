import { describe, expect, it } from 'vitest'
import type { Session } from '@/types/chat'
import type { SessionCardData } from './session-card-utils'
import {
  resolveModalSessionId,
  sortSessionCardsForTabs,
} from './session-tab-order'

function session(id: string, order: number, created_at = order): Session {
  return {
    id,
    name: id,
    order,
    created_at,
    updated_at: created_at,
    messages: [],
  }
}

function card(
  id: string,
  status: SessionCardData['status'],
  order: number,
  updatedAt = order
) {
  return {
    session: { ...session(id, order), updated_at: updatedAt },
    status,
  } as SessionCardData
}

describe('session tab ordering', () => {
  it('orders by creation date, oldest first', () => {
    const sorted = sortSessionCardsForTabs([
      card('third', 'idle', 30),
      card('first', 'waiting', 10),
      card('second', 'vibing', 20),
    ])

    expect(sorted.map(item => item.session.id)).toEqual([
      'first',
      'second',
      'third',
    ])
  })

  // [STRAJK FORK] Deliberate divergence from upstream 206dcf02, which sorts by
  // `updated_at` descending. Ordering must never move a session, so a finished
  // run may not promote it. Other UI surfaces finished work.
  it('ignores updated_at so a finished run never moves a session', () => {
    const sorted = sortSessionCardsForTabs([
      card('created-first', 'idle', 10, 9_999),
      card('created-second', 'idle', 20, 1),
      card('created-third', 'idle', 30, 5_000),
    ])

    expect(sorted.map(item => item.session.id)).toEqual([
      'created-first',
      'created-second',
      'created-third',
    ])
  })

  // [STRAJK FORK] Upstream pins "Code Review …" sessions to the front. That is
  // also a move, so it is not carried: review sessions sort by creation date
  // like everything else.
  it('does not pin code review sessions to the front', () => {
    const review = card('review-session', 'review', 99)
    review.session.name = 'Code Review · Claude · claude-opus-4-8[1m]'

    const sorted = sortSessionCardsForTabs([
      card('waiting', 'waiting', 10),
      card('running', 'vibing', 20),
      review,
    ])

    expect(sorted.map(item => item.session.id)).toEqual([
      'waiting',
      'running',
      'review-session',
    ])
  })

  // [STRAJK FORK] The one intentional exception to strict creation order.
  it('places a fork immediately after its parent, not at its own creation slot', () => {
    const parent = card('parent', 'idle', 10)
    const other = card('other', 'idle', 20)
    const fork = card('fork', 'idle', 30)
    fork.session.forked_from_session_id = 'parent'

    const sorted = sortSessionCardsForTabs([other, fork, parent])
    expect(sorted.map(item => item.session.id)).toEqual([
      'parent',
      'fork',
      'other',
    ])
  })

  it('treats a fork whose parent is absent as an ordinary session', () => {
    const orphan = card('orphan-fork', 'idle', 5)
    orphan.session.forked_from_session_id = 'not-in-this-list'

    const sorted = sortSessionCardsForTabs([card('later', 'idle', 50), orphan])
    expect(sorted.map(item => item.session.id)).toEqual([
      'orphan-fork',
      'later',
    ])
  })
})

describe('resolveModalSessionId', () => {
  it('keeps the active session when the sessions list is transiently empty', () => {
    expect(resolveModalSessionId('active-1', [])).toBe('active-1')
  })

  it('keeps the active session when it is still present', () => {
    expect(resolveModalSessionId('active-1', ['other', 'active-1'])).toBe(
      'active-1'
    )
  })

  it('falls back to the first session when active is missing from a non-empty list', () => {
    expect(resolveModalSessionId('gone', ['first', 'second'])).toBe('first')
  })

  it('returns null when there is no active session and no sessions', () => {
    expect(resolveModalSessionId(undefined, [])).toBeNull()
  })
})

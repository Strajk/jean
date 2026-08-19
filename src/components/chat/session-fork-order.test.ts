import { describe, expect, it } from 'vitest'
import type { Session } from '@/types/chat'
import {
  insertRestoredParentSession,
  insertSessionAfterForkParent,
  sortSessionsByCreatedAtWithForks,
  sortSessionCardsByCreatedAtWithForks,
  sortWithForkAdjacency,
} from './session-fork-order'
import type { SessionCardData } from './session-card-utils'

function session(
  id: string,
  created_at: number,
  forked_from_session_id?: string
): Session {
  return {
    id,
    name: id,
    order: created_at,
    created_at,
    updated_at: created_at,
    messages: [],
    forked_from_session_id,
  }
}

describe('sortWithForkAdjacency', () => {
  it('clusters a fork immediately after its parent in chronological lists', () => {
    // a (t=1), b (t=2), fork-of-a (t=3) — without adjacency fork is last
    const sorted = sortSessionsByCreatedAtWithForks([
      session('a', 1),
      session('b', 2),
      session('fork-a', 3, 'a'),
    ])
    expect(sorted.map(s => s.id)).toEqual(['a', 'fork-a', 'b'])
  })

  it('orders multiple forks of the same parent by created_at', () => {
    const sorted = sortSessionsByCreatedAtWithForks([
      session('a', 1),
      session('fork-late', 4, 'a'),
      session('b', 2),
      session('fork-early', 3, 'a'),
    ])
    expect(sorted.map(s => s.id)).toEqual(['a', 'fork-early', 'fork-late', 'b'])
  })

  it('nests fork-of-fork under its immediate parent', () => {
    const sorted = sortSessionsByCreatedAtWithForks([
      session('a', 1),
      session('b', 2),
      session('fork-a', 3, 'a'),
      session('fork-fork', 4, 'fork-a'),
    ])
    expect(sorted.map(s => s.id)).toEqual(['a', 'fork-a', 'fork-fork', 'b'])
  })

  it('treats missing parents as roots (archived / filtered parent)', () => {
    const sorted = sortSessionsByCreatedAtWithForks([
      session('b', 2),
      session('orphan-fork', 3, 'gone'),
      session('a', 1),
    ])
    expect(sorted.map(s => s.id)).toEqual(['a', 'b', 'orphan-fork'])
  })

  it('ignores self-parent cycles', () => {
    const sorted = sortSessionsByCreatedAtWithForks([
      session('loop', 2, 'loop'),
      session('a', 1),
    ])
    expect(sorted.map(s => s.id)).toEqual(['a', 'loop'])
  })

  it('is a no-op for empty and single-item lists', () => {
    expect(sortSessionsByCreatedAtWithForks([])).toEqual([])
    expect(
      sortSessionsByCreatedAtWithForks([session('a', 1)]).map(s => s.id)
    ).toEqual(['a'])
  })
})

describe('sortSessionCardsByCreatedAtWithForks', () => {
  it('works on session cards', () => {
    const cards = [
      { session: session('a', 1), status: 'idle' },
      { session: session('b', 2), status: 'idle' },
      { session: session('fork-a', 3, 'a'), status: 'idle' },
    ] as SessionCardData[]
    expect(
      sortSessionCardsByCreatedAtWithForks(cards).map(c => c.session.id)
    ).toEqual(['a', 'fork-a', 'b'])
  })
})

describe('insertSessionAfterForkParent', () => {
  it('inserts after the parent and existing sibling forks', () => {
    const existing = [
      session('a', 1),
      session('fork1', 2, 'a'),
      session('b', 3),
    ]
    const next = insertSessionAfterForkParent(
      existing,
      session('fork2', 4, 'a')
    )
    expect(next.map(s => s.id)).toEqual(['a', 'fork1', 'fork2', 'b'])
  })

  it('appends when parent is missing', () => {
    const existing = [session('a', 1)]
    const next = insertSessionAfterForkParent(
      existing,
      session('fork', 2, 'gone')
    )
    expect(next.map(s => s.id)).toEqual(['a', 'fork'])
  })
})

describe('insertRestoredParentSession', () => {
  it('inserts the parent immediately before its first child', () => {
    const existing = [session('other', 1), session('fork', 2, 'parent')]
    const next = insertRestoredParentSession(existing, session('parent', 0))
    expect(next.map(s => s.id)).toEqual(['other', 'parent', 'fork'])
  })

  it('is a no-op when the parent is already in the list', () => {
    const existing = [session('parent', 0), session('fork', 2, 'parent')]
    const next = insertRestoredParentSession(existing, session('parent', 0))
    expect(next.map(s => s.id)).toEqual(['parent', 'fork'])
  })

  it('prepends when no child is in the list', () => {
    const existing = [session('other', 1)]
    const next = insertRestoredParentSession(existing, session('parent', 0))
    expect(next.map(s => s.id)).toEqual(['parent', 'other'])
  })
})

describe('sortWithForkAdjacency custom base', () => {
  it('respects a custom base comparator for roots', () => {
    // Reverse chronological roots, forks still after parent
    const items = [
      { id: 'a', t: 1, parent: null as string | null },
      { id: 'b', t: 2, parent: null as string | null },
      { id: 'fork-a', t: 3, parent: 'a' },
    ]
    const sorted = sortWithForkAdjacency(
      items,
      i => i.id,
      i => i.parent,
      (x, y) => y.t - x.t
    )
    expect(sorted.map(i => i.id)).toEqual(['b', 'a', 'fork-a'])
  })
})

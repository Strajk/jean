import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  resolveBookmarkAssign,
  useSessionBookmarksStore,
} from './session-bookmarks-store'

const STORAGE_KEY = 'jean:session-bookmarks'

describe('session bookmarks store', () => {
  beforeEach(() => {
    // localStorage is a shared no-op vi.fn() mock (src/test/setup.ts); clear
    // recorded calls so assertions below only see this test's writes.
    vi.mocked(localStorage.setItem).mockClear()
    useSessionBookmarksStore.setState({ bookmarks: {} })
  })

  it('assigns and recalls a session by slot', () => {
    useSessionBookmarksStore.getState().assignBookmark(3, 'session-abc')
    expect(useSessionBookmarksStore.getState().getBookmark(3)).toBe(
      'session-abc'
    )
  })

  it('returns undefined for an empty slot', () => {
    expect(useSessionBookmarksStore.getState().getBookmark(7)).toBeUndefined()
  })

  it('overwrites the session in an occupied slot', () => {
    const { assignBookmark } = useSessionBookmarksStore.getState()
    assignBookmark(1, 'first')
    assignBookmark(1, 'second')
    expect(useSessionBookmarksStore.getState().getBookmark(1)).toBe('second')
  })

  it('moves a session to a new slot (one slot per session)', () => {
    const store = useSessionBookmarksStore.getState()
    store.assignBookmark(1, 'session-a')
    store.assignBookmark(2, 'session-a')
    expect(useSessionBookmarksStore.getState().getBookmark(1)).toBeUndefined()
    expect(useSessionBookmarksStore.getState().getBookmark(2)).toBe('session-a')
  })

  it('clears a slot', () => {
    const store = useSessionBookmarksStore.getState()
    store.assignBookmark(2, 'session-x')
    store.clearBookmark(2)
    expect(useSessionBookmarksStore.getState().getBookmark(2)).toBeUndefined()
  })

  it('does not create a new state reference on a no-op assign (mutation guard)', () => {
    useSessionBookmarksStore.getState().assignBookmark(4, 'same')
    const before = useSessionBookmarksStore.getState().bookmarks
    useSessionBookmarksStore.getState().assignBookmark(4, 'same')
    expect(useSessionBookmarksStore.getState().bookmarks).toBe(before)
  })

  it('persists assignments to localStorage', () => {
    useSessionBookmarksStore.getState().assignBookmark(5, 'persisted')
    expect(localStorage.setItem).toHaveBeenLastCalledWith(
      STORAGE_KEY,
      JSON.stringify({ 5: 'persisted' })
    )
  })

  it('assigns empty slots immediately and requires a second press to replace', () => {
    expect(
      resolveBookmarkAssign({
        slot: 1,
        sessionId: 'next',
        occupantId: undefined,
        pending: null,
        now: 1_000,
      })
    ).toBe('assign')
    expect(
      resolveBookmarkAssign({
        slot: 1,
        sessionId: 'same',
        occupantId: 'same',
        pending: null,
        now: 1_000,
      })
    ).toBe('assign')
    expect(
      resolveBookmarkAssign({
        slot: 1,
        sessionId: 'next',
        occupantId: 'occupant',
        pending: null,
        now: 1_000,
      })
    ).toBe('confirm')
    expect(
      resolveBookmarkAssign({
        slot: 1,
        sessionId: 'next',
        occupantId: 'occupant',
        pending: {
          slot: 1,
          sessionId: 'next',
          occupantId: 'occupant',
          expiresAt: 4_000,
        },
        now: 2_000,
      })
    ).toBe('assign')
    expect(
      resolveBookmarkAssign({
        slot: 1,
        sessionId: 'next',
        occupantId: 'occupant',
        pending: {
          slot: 1,
          sessionId: 'next',
          occupantId: 'occupant',
          expiresAt: 1_500,
        },
        now: 2_000,
      })
    ).toBe('confirm')
  })

  it('persists the removal when a slot is cleared', () => {
    const store = useSessionBookmarksStore.getState()
    store.assignBookmark(6, 'gone')
    store.clearBookmark(6)
    expect(localStorage.setItem).toHaveBeenLastCalledWith(
      STORAGE_KEY,
      JSON.stringify({})
    )
  })
})

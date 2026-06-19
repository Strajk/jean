import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getDetachedSessionIdsSnapshot,
  resetDetachedSessionStateForTests,
  setSessionDetached,
  subscribeDetachedSessionIds,
} from './detached-session-state'

beforeEach(() => {
  resetDetachedSessionStateForTests()
})

describe('detached session state', () => {
  it('tracks detached session ids and notifies subscribers only on changes', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeDetachedSessionIds(listener)

    setSessionDetached('session-1', true)
    setSessionDetached('session-1', true)

    expect(getDetachedSessionIdsSnapshot().has('session-1')).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)

    setSessionDetached('session-1', false)

    expect(getDetachedSessionIdsSnapshot().has('session-1')).toBe(false)
    expect(listener).toHaveBeenCalledTimes(2)

    unsubscribe()
    setSessionDetached('session-2', true)

    expect(listener).toHaveBeenCalledTimes(2)
  })
})

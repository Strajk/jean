import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  openDetachedSessionWindow,
  parseDetachedSessionParams,
} from './detached-session-window'
import {
  getDetachedSessionIdsSnapshot,
  resetDetachedSessionStateForTests,
} from './detached-session-state'

const mocks = vi.hoisted(() => ({
  native: true,
  invoke: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock('@/lib/environment', () => ({
  isNativeApp: () => mocks.native,
}))

vi.mock('@/lib/transport', () => ({
  invoke: mocks.invoke,
}))

vi.mock('sonner', () => ({
  toast: {
    error: mocks.toastError,
  },
}))

beforeEach(() => {
  mocks.native = true
  mocks.invoke.mockReset()
  mocks.invoke.mockResolvedValue(undefined)
  mocks.toastError.mockReset()
  resetDetachedSessionStateForTests()
})

describe('parseDetachedSessionParams', () => {
  it('returns null for normal app URLs', () => {
    expect(parseDetachedSessionParams('?foo=bar')).toBeNull()
  })

  it('parses a detached session URL', () => {
    expect(
      parseDetachedSessionParams(
        '?detached=session&sessionId=s1&worktreeId=w1&worktreePath=%2Ftmp%2Fwork&projectName=Jean&sessionName=Plan'
      )
    ).toEqual({
      sessionId: 's1',
      worktreeId: 'w1',
      worktreePath: '/tmp/work',
      projectName: 'Jean',
      sessionName: 'Plan',
    })
  })

  it('rejects incomplete detached session URLs', () => {
    expect(
      parseDetachedSessionParams('?detached=session&sessionId=s1&worktreeId=w1')
    ).toBeNull()
  })
})

describe('openDetachedSessionWindow', () => {
  it('invokes the native detached-session command with nullable session name', async () => {
    await openDetachedSessionWindow({
      sessionId: 's1',
      worktreeId: 'w1',
      worktreePath: '/tmp/work',
    })

    expect(mocks.invoke).toHaveBeenCalledWith('open_detached_session_window', {
      sessionId: 's1',
      worktreeId: 'w1',
      worktreePath: '/tmp/work',
      projectName: null,
      sessionName: null,
    })
    expect(mocks.toastError).not.toHaveBeenCalled()
    expect(getDetachedSessionIdsSnapshot().has('s1')).toBe(true)
  })

  it('passes project and session names to the native command when provided', async () => {
    await openDetachedSessionWindow({
      sessionId: 's1',
      worktreeId: 'w1',
      worktreePath: '/tmp/work',
      projectName: 'Jean Desktop',
      sessionName: 'Plan & Build',
    })

    expect(mocks.invoke).toHaveBeenCalledWith('open_detached_session_window', {
      sessionId: 's1',
      worktreeId: 'w1',
      worktreePath: '/tmp/work',
      projectName: 'Jean Desktop',
      sessionName: 'Plan & Build',
    })
  })

  it('stays web-safe by showing a native-only toast instead of invoking transport', async () => {
    mocks.native = false

    await openDetachedSessionWindow({
      sessionId: 's1',
      worktreeId: 'w1',
      worktreePath: '/tmp/work',
    })

    expect(mocks.invoke).not.toHaveBeenCalled()
    expect(mocks.toastError).toHaveBeenCalledWith(
      'Detached session windows are only available in the native app'
    )
    expect(getDetachedSessionIdsSnapshot().has('s1')).toBe(false)
  })
})

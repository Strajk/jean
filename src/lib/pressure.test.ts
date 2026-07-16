import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useChatStore } from '@/store/chat-store'
import { persistEnqueue } from '@/services/chat'
import type { Session } from '@/types/chat'
import { PRESSURE_PROMPT, maybeEnqueuePressureFollowup } from './pressure'

vi.mock('@/services/chat', () => ({
  // chatQueryKeys.session() is called by the helper to read the session cache.
  chatQueryKeys: { session: (id: string) => ['chat', 'session', id] },
  persistEnqueue: vi.fn(),
}))

// Minimal QueryClient stub — the helper only calls getQueryData to read backend.
function makeQueryClient(session?: Session) {
  return {
    getQueryData: vi.fn(() => session),
  } as unknown as Parameters<
    typeof maybeEnqueuePressureFollowup
  >[0]['queryClient']
}

const SID = 'session-1'
const WID = 'worktree-1'

function queueLen() {
  return useChatStore.getState().messageQueues[SID]?.length ?? 0
}

describe('maybeEnqueuePressureFollowup', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useChatStore.setState({
      pressureSessions: {},
      messageQueues: {},
      worktreePaths: { [WID]: '/tmp/wt' },
      selectedModels: { [SID]: 'claude-sonnet-4-5' },
      selectedProviders: {},
      executionModes: {},
      thinkingLevels: {},
      effortLevels: {},
    })
  })

  it('does nothing when pressure mode is off', () => {
    maybeEnqueuePressureFollowup({
      sessionId: SID,
      worktreeId: WID,
      lastSentMessage: 'do the thing',
      queryClient: makeQueryClient(),
    })
    expect(queueLen()).toBe(0)
    expect(persistEnqueue).not.toHaveBeenCalled()
  })

  it('enqueues the nudge after a real turn when pressure is on', () => {
    useChatStore.getState().setPressure(SID, true)
    maybeEnqueuePressureFollowup({
      sessionId: SID,
      worktreeId: WID,
      lastSentMessage: 'do the thing',
      queryClient: makeQueryClient(),
    })
    const queue = useChatStore.getState().messageQueues[SID] ?? []
    expect(queue).toHaveLength(1)
    expect(queue[0]?.message).toBe(PRESSURE_PROMPT)
    // Reuses the session's current model.
    expect(queue[0]?.model).toBe('claude-sonnet-4-5')
    expect(persistEnqueue).toHaveBeenCalledTimes(1)
  })

  it('loop guard: does not nudge a turn that was itself the nudge', () => {
    useChatStore.getState().setPressure(SID, true)
    maybeEnqueuePressureFollowup({
      sessionId: SID,
      worktreeId: WID,
      lastSentMessage: PRESSURE_PROMPT,
      queryClient: makeQueryClient(),
    })
    expect(queueLen()).toBe(0)
    expect(persistEnqueue).not.toHaveBeenCalled()
  })

  it('idle-only: skips the nudge while user messages are queued', () => {
    useChatStore.getState().setPressure(SID, true)
    useChatStore.setState({
      messageQueues: {
        [SID]: [
          {
            id: 'user-1',
            message: 'more work',
            pendingImages: [],
            pendingFiles: [],
            pendingSkills: [],
            pendingTextFiles: [],
            model: 'claude-sonnet-4-5',
            provider: null,
            executionMode: 'build',
            thinkingLevel: 'off',
            queuedAt: Date.now(),
          },
        ],
      },
    })
    maybeEnqueuePressureFollowup({
      sessionId: SID,
      worktreeId: WID,
      lastSentMessage: 'do the thing',
      queryClient: makeQueryClient(),
    })
    // Still just the one user message — no nudge appended.
    expect(queueLen()).toBe(1)
    expect(persistEnqueue).not.toHaveBeenCalled()
  })

  it('carries the non-claude backend onto the nudge', () => {
    useChatStore.getState().setPressure(SID, true)
    maybeEnqueuePressureFollowup({
      sessionId: SID,
      worktreeId: WID,
      lastSentMessage: 'do the thing',
      queryClient: makeQueryClient({ backend: 'codex' } as Session),
    })
    expect(useChatStore.getState().messageQueues[SID]?.[0]?.backend).toBe(
      'codex'
    )
  })
})

describe('chat-store pressure toggle', () => {
  beforeEach(() => {
    useChatStore.setState({ pressureSessions: {} })
  })

  it('toggles on and off and reports state', () => {
    const store = useChatStore.getState()
    expect(store.isPressureEnabled(SID)).toBe(false)
    expect(store.togglePressure(SID)).toBe(true)
    expect(useChatStore.getState().isPressureEnabled(SID)).toBe(true)
    expect(useChatStore.getState().togglePressure(SID)).toBe(false)
    expect(useChatStore.getState().isPressureEnabled(SID)).toBe(false)
  })
})

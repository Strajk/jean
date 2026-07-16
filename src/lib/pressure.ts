import type { QueryClient } from '@tanstack/react-query'
import { useChatStore } from '@/store/chat-store'
import { chatQueryKeys, persistEnqueue } from '@/services/chat'
import { generateId } from '@/lib/uuid'
import type { QueuedMessage, Session } from '@/types/chat'

/**
 * The predefined "pressure" nudge. LLMs frequently stop short of fully
 * completing a request; a small extra push measurably improves how much of the
 * ask actually gets done. Kept as a single exported constant because it doubles
 * as the loop guard: a turn whose last user message equals this text is itself
 * a pressure turn and must not spawn another nudge.
 */
export const PRESSURE_PROMPT =
  'Double-check that you fully accomplished everything I asked for — do not stop early or leave loose ends. If anything is still incomplete or could be done more thoroughly, finish it now. If you are confident everything is genuinely done, just reply with a short summary of what you did.'

/**
 * After a turn completes, enqueue one pressure nudge for the session when
 * pressure mode is on. Reuses the normal queue → useQueueProcessor path so the
 * nudge behaves exactly like a user-typed follow-up (optimistic user bubble,
 * persistence, cross-client sync).
 *
 * MUST be called while the session is still marked as sending (i.e. just before
 * completeSession), mirroring handleSubmit's enqueue-while-busy pattern: the
 * queue processor stays idle until sending clears, which gives the
 * fire-and-forget persistEnqueue time to land on the backend before the
 * processor's atomic dequeue runs (otherwise the message would be dropped).
 *
 * Guards (all must pass):
 *  - pressure mode enabled for the session
 *  - the just-completed turn was NOT itself a pressure turn (loop guard)
 *  - no user-queued messages pending (pressure only fills idle time; user work
 *    takes priority and the nudge fires once after the queue drains)
 */
export function maybeEnqueuePressureFollowup(params: {
  sessionId: string
  worktreeId: string
  /** lastSentMessages[sessionId] captured BEFORE chat:done clears it */
  lastSentMessage: string | undefined
  queryClient: QueryClient
}): void {
  const { sessionId, worktreeId, lastSentMessage, queryClient } = params
  const store = useChatStore.getState()

  if (!store.pressureSessions[sessionId]) return
  // Loop guard: never nudge a nudge.
  if (lastSentMessage === PRESSURE_PROMPT) return
  // Idle-only: if the user already lined up more work, skip the nudge.
  if ((store.messageQueues[sessionId]?.length ?? 0) > 0) return

  const worktreePath = store.worktreePaths[worktreeId]
  if (!worktreePath) return

  // Reuse the session's current settings so the nudge runs like the prior turn.
  // MCP config is intentionally not reconstructed here (exploratory feature):
  // the nudge relies on built-in tools, which cover the "did you finish?" check.
  const session = queryClient.getQueryData<Session>(
    chatQueryKeys.session(sessionId)
  )
  const backend = session?.backend

  const msg: QueuedMessage = {
    id: generateId(),
    message: PRESSURE_PROMPT,
    pendingImages: [],
    pendingFiles: [],
    pendingSkills: [],
    pendingTextFiles: [],
    model: store.selectedModels[sessionId] ?? '',
    provider: store.selectedProviders[sessionId] ?? null,
    executionMode: store.executionModes[sessionId] ?? 'build',
    thinkingLevel: store.thinkingLevels[sessionId] ?? 'off',
    effortLevel: store.effortLevels[sessionId],
    backend: backend && backend !== 'claude' ? backend : undefined,
    queuedAt: Date.now(),
  }

  store.enqueueMessage(sessionId, msg)
  persistEnqueue(worktreeId, worktreePath, sessionId, msg)
}

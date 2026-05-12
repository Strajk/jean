// ============================================================================
// [STRAJK FORK] Highlight thread state — side discussions about selected text.
// ============================================================================
//
// A thread is a small multi-turn Q&A anchored to a yellow highlight. Threads
// are persisted to disk (see `useHighlightThreadPersistence`) so they survive
// app restarts; the backend Claude process is detached and survives the popover
// being closed/reopened within a session. When the user reopens an in-flight
// thread, the store reflects whatever has streamed in so far via
// `highlight-thread:chunk` events.
//
// Keyed by `threadId` which is also stored as `highlightId` so a click on the
// existing yellow highlight can re-open the same thread.
//
// To revert: delete this file and the `useHighlightThreadEvents` hook, the
// `useHighlightThreadPersistence` hook, the `HighlightThreadPanel` component,
// and the small additions in `HighlightActionPopover` and `ChatWindow`.

import { create } from 'zustand'
import { devtools } from 'zustand/middleware'

export type HighlightThreadStatus =
  | 'streaming'
  | 'done'
  | 'error'
  | 'cancelled'

/** One question/answer exchange within a thread. */
export interface HighlightTurn {
  /** The user's question for this turn. */
  prompt: string
  /** Streamed answer accumulated so far. */
  answer: string
  status: HighlightThreadStatus
  error?: string
}

export interface HighlightThread {
  id: string
  sessionId: string
  /** The persisted highlight this thread is anchored to (for revisit). */
  highlightId: string
  /** The text the user highlighted (passed as context to Claude). */
  quotedText: string
  /** Full text of the message the highlight was made in (for disambiguation). */
  messageContext?: string
  /** Ordered exchanges. The last one is the in-flight / most recent turn. */
  turns: HighlightTurn[]
  /** Unix ms — used for ordering, not displayed. */
  startedAt: number
}

/**
 * What the floating panel is currently anchored to. Set by the action popover
 * (on "Ask") or by clicking on an existing yellow highlight that has a
 * thread. `null` = panel hidden.
 */
export interface HighlightThreadPanelTarget {
  threadId: string
  highlightId: string
  sessionId: string
  quotedText: string
  /** Full text of the source message (passed to Claude for disambiguation). */
  messageContext?: string
  x: number
  y: number
  /** True for a brand-new thread (panel shows input field first). */
  isNew: boolean
}

/** The persisted slice of the store (no transient panel/anchor state). */
export interface PersistedHighlightThreads {
  threads: Record<string, HighlightThread>
  threadByHighlight: Record<string, string>
}

interface HighlightThreadsState {
  /** thread_id -> thread */
  threads: Record<string, HighlightThread>
  /** highlight_id -> thread_id (for revisit-by-highlight). */
  threadByHighlight: Record<string, string>
  /** What the floating panel should show, if anything. */
  activePanelTarget: HighlightThreadPanelTarget | null

  startThread: (thread: HighlightThread) => void
  /** Append a new (streaming) follow-up turn to an existing thread. */
  addTurn: (threadId: string, prompt: string) => void
  appendChunk: (threadId: string, chunk: string) => void
  markDone: (threadId: string, fullContent?: string) => void
  markError: (threadId: string, error: string) => void
  markCancelled: (threadId: string) => void
  removeThread: (threadId: string) => void
  getThreadByHighlight: (highlightId: string) => HighlightThread | undefined
  openPanel: (target: HighlightThreadPanelTarget) => void
  closePanel: () => void
  /** Replace store contents with persisted data loaded from disk. */
  hydrate: (data: PersistedHighlightThreads) => void
}

/**
 * Update the last (in-flight) turn of a thread immutably. No-ops if the thread
 * or its turns don't exist. Returns the new threads map, or the same reference
 * when nothing changed (so subscribers aren't needlessly notified).
 */
function updateLastTurn(
  threads: Record<string, HighlightThread>,
  threadId: string,
  updater: (turn: HighlightTurn) => HighlightTurn
): Record<string, HighlightThread> {
  const t = threads[threadId]
  if (!t || t.turns.length === 0) return threads
  const lastIndex = t.turns.length - 1
  const lastTurn = t.turns[lastIndex]
  if (!lastTurn) return threads
  const updated = updater(lastTurn)
  if (updated === lastTurn) return threads
  const turns = t.turns.slice()
  turns[lastIndex] = updated
  return { ...threads, [threadId]: { ...t, turns } }
}

export const useHighlightThreadsStore = create<HighlightThreadsState>()(
  devtools(
    (set, get) => ({
      threads: {},
      threadByHighlight: {},
      activePanelTarget: null,

      openPanel: target =>
        set({ activePanelTarget: target }, false, 'highlightThreads/openPanel'),
      closePanel: () =>
        set({ activePanelTarget: null }, false, 'highlightThreads/closePanel'),

      startThread: thread =>
        set(
          state => ({
            threads: { ...state.threads, [thread.id]: thread },
            threadByHighlight: {
              ...state.threadByHighlight,
              [thread.highlightId]: thread.id,
            },
          }),
          false,
          'highlightThreads/start'
        ),

      addTurn: (threadId, prompt) =>
        set(
          state => {
            const t = state.threads[threadId]
            if (!t) return state
            return {
              threads: {
                ...state.threads,
                [threadId]: {
                  ...t,
                  turns: [
                    ...t.turns,
                    { prompt, answer: '', status: 'streaming' as const },
                  ],
                },
              },
            }
          },
          false,
          'highlightThreads/addTurn'
        ),

      appendChunk: (threadId, chunk) =>
        set(
          state => ({
            threads: updateLastTurn(state.threads, threadId, turn => ({
              ...turn,
              answer: turn.answer + chunk,
              // Keep status as streaming even if a stray chunk arrives after
              // done — defensive, costs nothing.
              status: turn.status === 'done' ? 'done' : 'streaming',
            })),
          }),
          false,
          'highlightThreads/chunk'
        ),

      markDone: (threadId, fullContent) =>
        set(
          state => ({
            threads: updateLastTurn(state.threads, threadId, turn => {
              // Use fullContent if provided AND we somehow missed chunks
              // (e.g. result-only line with no preceding assistant blocks).
              // Otherwise trust the streamed answer.
              const answer =
                fullContent && fullContent.length > turn.answer.length
                  ? fullContent
                  : turn.answer
              return { ...turn, answer, status: 'done' }
            }),
          }),
          false,
          'highlightThreads/done'
        ),

      markError: (threadId, error) =>
        set(
          state => ({
            threads: updateLastTurn(state.threads, threadId, turn => ({
              ...turn,
              status: 'error',
              error,
            })),
          }),
          false,
          'highlightThreads/error'
        ),

      markCancelled: threadId =>
        set(
          state => ({
            threads: updateLastTurn(state.threads, threadId, turn => ({
              ...turn,
              status: 'cancelled',
            })),
          }),
          false,
          'highlightThreads/cancelled'
        ),

      removeThread: threadId =>
        set(
          state => {
            const t = state.threads[threadId]
            if (!t) return state
            const { [threadId]: _, ...rest } = state.threads
            const { [t.highlightId]: __, ...restByHl } = state.threadByHighlight
            return { threads: rest, threadByHighlight: restByHl }
          },
          false,
          'highlightThreads/remove'
        ),

      getThreadByHighlight: highlightId => {
        const tid = get().threadByHighlight[highlightId]
        return tid ? get().threads[tid] : undefined
      },

      hydrate: data =>
        set(
          () => {
            // Any turn that was mid-stream when the app last closed is dead —
            // the detached process and its tail thread don't survive a restart,
            // so its answer can never complete. Mark it cancelled (keeping the
            // partial answer) so the user can re-ask or discard, rather than
            // leaving a spinner that never resolves.
            const threads: Record<string, HighlightThread> = {}
            for (const [id, thread] of Object.entries(data.threads ?? {})) {
              threads[id] = {
                ...thread,
                turns: (thread.turns ?? []).map(turn =>
                  turn.status === 'streaming'
                    ? { ...turn, status: 'cancelled' as const }
                    : turn
                ),
              }
            }
            return {
              threads,
              threadByHighlight: data.threadByHighlight ?? {},
            }
          },
          false,
          'highlightThreads/hydrate'
        ),
    }),
    { name: 'highlight-threads-store' }
  )
)

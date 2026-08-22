// ============================================================================
// [STRAJK FORK] Prompt wording review — disposable side suggestions.
// ============================================================================
//
// Reviews an already-sent user message and shows rewrite variants in a docked
// panel. Does not touch the linear thread. Same chrome as ephemeral
// (DockedRightPanel, one slot per session). See xx-wording-review.md.
//
// To revert: delete this file, the persistence hook, WordingReviewPanel, and
// the MessageItem / ChatWindow / App wiring.

import { create } from 'zustand'
import { devtools } from 'zustand/middleware'
import { invoke } from '@/lib/transport'
import { stripAllMarkers } from '@/components/chat/message-content-utils'

export type WordingReviewStatus = 'loading' | 'done' | 'error'

export type WordingReviewStyle = 'tightened' | 'structured' | 'minimal' | string

export interface WordingReviewVariant {
  style: WordingReviewStyle
  why: string
  text: string
}

export interface WordingReviewRun {
  sessionId: string
  messageId: string
  originalText: string
  critique: string
  variants: WordingReviewVariant[]
  error?: string
  status: WordingReviewStatus
  startedAt: number
  updatedAt: number
}

export interface PersistedWordingReviews {
  runs: Record<string, WordingReviewRun>
}

interface WordingReviewState {
  runs: Record<string, WordingReviewRun>
  dismissed: Record<string, boolean>
  startRun: (sessionId: string, messageId: string, originalText: string) => void
  completeRun: (
    sessionId: string,
    result: { critique: string; variants: WordingReviewVariant[] }
  ) => void
  failRun: (sessionId: string, error: string) => void
  discardRun: (sessionId: string) => void
  dismissPanel: (sessionId: string) => void
  showPanel: (sessionId: string) => void
  hydrate: (data: PersistedWordingReviews) => void
}

export const useWordingReviewStore = create<WordingReviewState>()(
  devtools(
    set => ({
      runs: {},
      dismissed: {},

      startRun: (sessionId, messageId, originalText) =>
        set(
          state => ({
            runs: {
              ...state.runs,
              [sessionId]: {
                sessionId,
                messageId,
                originalText,
                critique: '',
                variants: [],
                status: 'loading',
                startedAt: Date.now(),
                updatedAt: Date.now(),
              },
            },
            dismissed: { ...state.dismissed, [sessionId]: false },
          }),
          false,
          'wordingReview/start'
        ),

      completeRun: (sessionId, result) =>
        set(
          state => {
            const run = state.runs[sessionId]
            if (!run) return state
            return {
              runs: {
                ...state.runs,
                [sessionId]: {
                  ...run,
                  critique: result.critique,
                  variants: result.variants,
                  status: 'done',
                  updatedAt: Date.now(),
                },
              },
            }
          },
          false,
          'wordingReview/complete'
        ),

      failRun: (sessionId, error) =>
        set(
          state => {
            const run = state.runs[sessionId]
            if (!run) return state
            return {
              runs: {
                ...state.runs,
                [sessionId]: {
                  ...run,
                  error,
                  status: 'error',
                  updatedAt: Date.now(),
                },
              },
            }
          },
          false,
          'wordingReview/fail'
        ),

      discardRun: sessionId =>
        set(
          state => {
            if (!(sessionId in state.runs) && !(sessionId in state.dismissed)) {
              return state
            }
            const { [sessionId]: _removed, ...rest } = state.runs
            const { [sessionId]: _dismissed, ...restDismissed } =
              state.dismissed
            return { runs: rest, dismissed: restDismissed }
          },
          false,
          'wordingReview/discard'
        ),

      dismissPanel: sessionId =>
        set(
          state => {
            if (!(sessionId in state.runs) || state.dismissed[sessionId]) {
              return state
            }
            return { dismissed: { ...state.dismissed, [sessionId]: true } }
          },
          false,
          'wordingReview/dismiss'
        ),

      showPanel: sessionId =>
        set(
          state => {
            if (!(sessionId in state.runs) || !state.dismissed[sessionId]) {
              return state
            }
            return { dismissed: { ...state.dismissed, [sessionId]: false } }
          },
          false,
          'wordingReview/show'
        ),

      hydrate: data =>
        set(
          () => {
            const runs: Record<string, WordingReviewRun> = {}
            for (const [id, run] of Object.entries(data.runs ?? {})) {
              runs[id] =
                run.status === 'loading'
                  ? {
                      ...run,
                      status: 'error',
                      error: 'Interrupted (app restarted)',
                    }
                  : run
            }
            return { runs }
          },
          false,
          'wordingReview/hydrate'
        ),
    }),
    { name: 'wording-review-store' }
  )
)

export const WORDING_STYLE_LABELS: Record<string, string> = {
  tightened: 'Tightened',
  structured: 'Structured',
  minimal: 'Minimal',
}

export function wordingStyleLabel(style: string): string {
  return WORDING_STYLE_LABELS[style] ?? style
}

export async function startWordingReview(args: {
  sessionId: string
  messageId: string
  originalText: string
  workingDir?: string
}): Promise<void> {
  const originalText = stripAllMarkers(args.originalText).trim()
  if (!originalText) return
  useWordingReviewStore
    .getState()
    .startRun(args.sessionId, args.messageId, originalText)
  try {
    const result = await invoke<{
      critique: string
      variants: WordingReviewVariant[]
    }>('run_wording_review', {
      sessionId: args.sessionId,
      messageId: args.messageId,
      originalText,
      workingDir: args.workingDir,
    })
    useWordingReviewStore.getState().completeRun(args.sessionId, result)
  } catch (e) {
    useWordingReviewStore.getState().failRun(args.sessionId, String(e))
  }
}

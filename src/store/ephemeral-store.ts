// ============================================================================
// [STRAJK FORK] Ephemeral sessions store — disposable read-only side prompts.
// ============================================================================
//
// An ephemeral run is a single, throwaway, read-only prompt fired against a
// session's full transcript (see `.strajk/customizations/xx-ephemeral-sessions.md`).
// It never touches the linear thread; the result lives in a floating side panel
// the user reads and discards.
//
// POC shape:
//   - SINGLE SLOT per session: firing a new prompt replaces the session's run.
//     (Deliberate POC simplification — expected to grow into a stack later.)
//   - Runs are PERSISTED per session (see `useEphemeralPersistence`) so they
//     survive an app restart until discarded.
//   - The panel is TIED TO ONE SESSION: it shows the active session's run only.
//
// To revert: delete this file, the `useEphemeralPersistence` hook, the
// `EphemeralPanel` component, the `EphemeralButton`, and the small additions in
// `ChatToolbar`, `ChatWindow`, and `App`.

import { create } from 'zustand'
import { devtools } from 'zustand/middleware'
import { invoke } from '@/lib/transport'

export type EphemeralStatus = 'loading' | 'done' | 'error'

export interface EphemeralRun {
  sessionId: string
  /** The disposable prompt the user fired. Shown in the panel header. */
  prompt: string
  /** Free-form markdown answer (empty until done). */
  response: string
  error?: string
  status: EphemeralStatus
  /** Unix ms — used for the elapsed-time readout while loading. */
  startedAt: number
  updatedAt: number
}

/** The persisted slice (no transient dismiss state). */
export interface PersistedEphemeralRuns {
  runs: Record<string, EphemeralRun>
}

interface EphemeralState {
  /** sessionId -> run (single slot per session). */
  runs: Record<string, EphemeralRun>
  /**
   * Transient (not persisted): sessions whose panel the user closed with the X
   * button. Keeps the run on disk but hides the panel until reopened (Cmd+D or
   * "Show last result"). Discard (trash) removes the run entirely instead.
   */
  dismissed: Record<string, boolean>
  /**
   * Transient: whether the ⚡ preset menu is open. Controlled here (rather than
   * inside the button) so the Cmd+D shortcut can open it when the composer is
   * empty.
   */
  presetMenuOpen: boolean

  startRun: (sessionId: string, prompt: string) => void
  completeRun: (sessionId: string, response: string) => void
  failRun: (sessionId: string, error: string) => void
  discardRun: (sessionId: string) => void
  dismissPanel: (sessionId: string) => void
  /** Re-show a closed (kept) result without starting a new run. */
  showPanel: (sessionId: string) => void
  /** Close if visible, reopen if dismissed. No-op when this session has no run. */
  togglePanel: (sessionId: string) => void
  setPresetMenuOpen: (open: boolean) => void
  hydrate: (data: PersistedEphemeralRuns) => void
}

export const useEphemeralStore = create<EphemeralState>()(
  devtools(
    set => ({
      runs: {},
      dismissed: {},
      presetMenuOpen: false,

      startRun: (sessionId, prompt) =>
        set(
          state => ({
            runs: {
              ...state.runs,
              [sessionId]: {
                sessionId,
                prompt,
                response: '',
                status: 'loading',
                startedAt: Date.now(),
                updatedAt: Date.now(),
              },
            },
            // Firing re-opens the panel for this session (clear any prior close).
            dismissed: { ...state.dismissed, [sessionId]: false },
          }),
          false,
          'ephemeral/start'
        ),

      completeRun: (sessionId, response) =>
        set(
          state => {
            const run = state.runs[sessionId]
            if (!run) return state
            return {
              runs: {
                ...state.runs,
                [sessionId]: {
                  ...run,
                  response,
                  status: 'done',
                  updatedAt: Date.now(),
                },
              },
            }
          },
          false,
          'ephemeral/complete'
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
          'ephemeral/fail'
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
          'ephemeral/discard'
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
          'ephemeral/dismiss'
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
          'ephemeral/show'
        ),

      togglePanel: sessionId =>
        set(
          state => {
            if (!(sessionId in state.runs)) return state
            const nextDismissed = !state.dismissed[sessionId]
            return {
              dismissed: { ...state.dismissed, [sessionId]: nextDismissed },
            }
          },
          false,
          'ephemeral/toggle'
        ),

      setPresetMenuOpen: open =>
        set(
          state => {
            if (state.presetMenuOpen === open) return state
            return { presetMenuOpen: open }
          },
          false,
          'ephemeral/setPresetMenuOpen'
        ),

      hydrate: data =>
        set(
          () => {
            // A run that was mid-flight when the app closed is dead — the
            // blocking one-shot doesn't survive a restart, so mark it errored
            // (keeping the prompt) rather than leaving a spinner that never
            // resolves.
            const runs: Record<string, EphemeralRun> = {}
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
          'ephemeral/hydrate'
        ),
    }),
    { name: 'ephemeral-store' }
  )
)

/**
 * Curated preset prompts, surfaced when the composer is empty and the user
 * clicks the ⚡ button. These lean into what ephemeral runs are uniquely good
 * at: blunt critique, alternative approaches, and meta-questions you'd rather
 * NOT commit to the linear thread — reasoned over the conversation so far.
 * `label` is the menu row; `prompt` is what gets sent to Grok.
 */
export interface EphemeralPreset {
  label: string
  hint: string
  prompt: string
}

export const EPHEMERAL_PRESETS: EphemeralPreset[] = [
  {
    label: 'Over-ambitious dev',
    hint: 'Deep analysis + next steps, no effort limits',
    prompt:
      'You are an over-ambitious developer. Deeply analyze the problem and suggest improvements and next steps, ignoring effort constraints.',
  },
  {
    label: 'Red team',
    hint: 'Argue the strongest case against this approach',
    prompt:
      'You are a skeptical senior reviewer who thinks this approach is wrong. Argue the strongest case against what is being built here. What will bite us in 3 months?',
  },
  {
    label: 'Pre-mortem',
    hint: "It's 6 months later and this failed — why?",
    prompt:
      'It is 6 months later and this feature failed or caused an incident. Write the post-mortem: what most likely went wrong and why.',
  },
  {
    label: 'Blind spots',
    hint: 'Unstated assumptions we haven’t questioned',
    prompt:
      'Based on the whole conversation, what are the unstated assumptions and blind spots? What have we not questioned that we should?',
  },
  {
    label: '3 other approaches',
    hint: 'Fundamentally different directions',
    prompt:
      'Ignore the direction we have taken. Propose 3 fundamentally different approaches to this problem, with the key trade-off of each in one line. Do not pick a favorite.',
  },
  {
    label: 'YAGNI pass',
    hint: 'What is over-engineered or premature?',
    prompt:
      'What in this plan is over-engineered or premature? What is the smallest version that delivers 80% of the value?',
  },
  {
    label: 'Edge cases',
    hint: 'Failure modes we have not addressed',
    prompt:
      'List the edge cases, race conditions, and failure modes this discussion has NOT addressed yet. Rank them by likelihood times damage.',
  },
  {
    label: 'Where are we?',
    hint: 'Decided vs. still-open, in 5 bullets',
    prompt:
      'Summarize what this conversation has actually decided versus what is still open. Where are we, in 5 bullets?',
  },
]

/**
 * Fire a disposable one-shot ephemeral prompt for a session. Flips the store to
 * loading, invokes Grok in the background (read-only), then records the result.
 * Shared by the composer button (and any future trigger). Fire-and-forget — the
 * caller doesn't await; the panel reflects progress from the store.
 */
export async function startEphemeralRun(
  sessionId: string,
  prompt: string,
  workingDir: string | undefined
): Promise<void> {
  const trimmed = prompt.trim()
  if (!trimmed) return
  useEphemeralStore.getState().startRun(sessionId, trimmed)
  try {
    const response = await invoke<string>('run_ephemeral_grok', {
      sessionId,
      prompt: trimmed,
      workingDir,
    })
    useEphemeralStore.getState().completeRun(sessionId, response)
  } catch (e) {
    useEphemeralStore.getState().failRun(sessionId, String(e))
  }
}

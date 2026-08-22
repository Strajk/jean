import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  startWordingReview,
  useWordingReviewStore,
  wordingStyleLabel,
  type WordingReviewRun,
} from './wording-review-store'

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
}))

vi.mock('@/lib/transport', () => ({
  invoke: mocks.invoke,
}))

function makeRun(overrides: Partial<WordingReviewRun> = {}): WordingReviewRun {
  return {
    sessionId: 'session-1',
    messageId: 'user-1',
    originalText: 'please look into this',
    critique: 'Too vague.',
    variants: [
      {
        style: 'tightened',
        why: 'Names the file.',
        text: 'Fix the null crash in src/a.ts.',
      },
    ],
    status: 'done',
    startedAt: 1,
    updatedAt: 2,
    ...overrides,
  }
}

describe('wording-review-store', () => {
  beforeEach(() => {
    useWordingReviewStore.setState({
      runs: {},
      dismissed: {},
    })
    mocks.invoke.mockReset()
  })

  it('Close hides the panel without deleting the run', () => {
    const run = makeRun()
    useWordingReviewStore.setState({ runs: { 'session-1': run } })

    useWordingReviewStore.getState().dismissPanel('session-1')

    const state = useWordingReviewStore.getState()
    expect(state.dismissed['session-1']).toBe(true)
    expect(state.runs['session-1']).toEqual(run)
  })

  it('showPanel reopens the kept result', () => {
    const run = makeRun()
    useWordingReviewStore.setState({
      runs: { 'session-1': run },
      dismissed: { 'session-1': true },
    })

    useWordingReviewStore.getState().showPanel('session-1')

    expect(useWordingReviewStore.getState().dismissed['session-1']).toBe(false)
    expect(useWordingReviewStore.getState().runs['session-1']).toEqual(run)
  })

  it('Discard removes the run', () => {
    useWordingReviewStore.setState({ runs: { 'session-1': makeRun() } })
    useWordingReviewStore.getState().discardRun('session-1')
    expect(useWordingReviewStore.getState().runs['session-1']).toBeUndefined()
  })

  it('hydrate marks in-flight runs as interrupted', () => {
    useWordingReviewStore.getState().hydrate({
      runs: {
        'session-1': makeRun({ status: 'loading' }),
      },
    })
    const run = useWordingReviewStore.getState().runs['session-1']
    expect(run?.status).toBe('error')
    expect(run?.error).toMatch(/Interrupted/)
  })

  it('startWordingReview loads then completes', async () => {
    mocks.invoke.mockResolvedValue({
      critique: 'Too vague.',
      variants: [{ style: 'minimal', why: 'Short.', text: 'Fix src/a.ts.' }],
    })

    await startWordingReview({
      sessionId: 'session-1',
      messageId: 'user-1',
      originalText: 'please look into this',
      workingDir: '/tmp/wt',
    })

    expect(mocks.invoke).toHaveBeenCalledWith('run_wording_review', {
      sessionId: 'session-1',
      messageId: 'user-1',
      originalText: 'please look into this',
      workingDir: '/tmp/wt',
    })
    const run = useWordingReviewStore.getState().runs['session-1']
    expect(run?.status).toBe('done')
    expect(run?.critique).toBe('Too vague.')
    expect(run?.variants[0]?.style).toBe('minimal')
    expect(useWordingReviewStore.getState().dismissed['session-1']).toBe(false)
  })

  it('startWordingReview records errors', async () => {
    mocks.invoke.mockRejectedValue(new Error('CLI failed'))

    await startWordingReview({
      sessionId: 'session-1',
      messageId: 'user-1',
      originalText: 'fix it',
    })

    const run = useWordingReviewStore.getState().runs['session-1']
    expect(run?.status).toBe('error')
    expect(run?.error).toContain('CLI failed')
  })

  it('wordingStyleLabel maps known styles', () => {
    expect(wordingStyleLabel('tightened')).toBe('Tightened')
    expect(wordingStyleLabel('custom')).toBe('custom')
  })
})

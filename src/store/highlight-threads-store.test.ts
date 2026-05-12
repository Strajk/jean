// [STRAJK FORK] Tests for the multi-turn + hydrate logic of the highlight
// threads store. See xx-highlight-ask.md.

import { beforeEach, describe, expect, it } from 'vitest'
import {
  useHighlightThreadsStore,
  type HighlightThread,
} from './highlight-threads-store'

function makeThread(overrides: Partial<HighlightThread> = {}): HighlightThread {
  return {
    id: 't1',
    sessionId: 's1',
    highlightId: 'h1',
    quotedText: 'foo',
    turns: [{ prompt: 'what is this?', answer: '', status: 'streaming' }],
    startedAt: 0,
    ...overrides,
  }
}

describe('highlight-threads-store', () => {
  beforeEach(() => {
    useHighlightThreadsStore.setState({
      threads: {},
      threadByHighlight: {},
      activePanelTarget: null,
    })
  })

  it('streams chunks into the last turn and completes it', () => {
    const s = useHighlightThreadsStore.getState()
    s.startThread(makeThread())
    s.appendChunk('t1', 'It ')
    s.appendChunk('t1', 'is a widget.')
    s.markDone('t1')

    const t = useHighlightThreadsStore.getState().threads.t1
    expect(t?.turns).toHaveLength(1)
    expect(t?.turns[0]?.answer).toBe('It is a widget.')
    expect(t?.turns[0]?.status).toBe('done')
    // The highlight -> thread index is populated for revisit-by-click.
    expect(useHighlightThreadsStore.getState().threadByHighlight.h1).toBe('t1')
  })

  it('appends a follow-up turn and streams into it without touching prior turns', () => {
    const s = useHighlightThreadsStore.getState()
    s.startThread(makeThread())
    s.appendChunk('t1', 'first answer')
    s.markDone('t1')

    s.addTurn('t1', 'follow-up?')
    s.appendChunk('t1', 'second answer')
    s.markDone('t1')

    const t = useHighlightThreadsStore.getState().threads.t1
    expect(t?.turns).toHaveLength(2)
    expect(t?.turns[0]).toMatchObject({ answer: 'first answer', status: 'done' })
    expect(t?.turns[1]).toMatchObject({
      prompt: 'follow-up?',
      answer: 'second answer',
      status: 'done',
    })
  })

  it('hydrate normalizes mid-stream turns to cancelled, preserving partial text', () => {
    const s = useHighlightThreadsStore.getState()
    s.hydrate({
      threads: {
        t1: makeThread({
          turns: [
            { prompt: 'q1', answer: 'done answer', status: 'done' },
            { prompt: 'q2', answer: 'partial', status: 'streaming' },
          ],
        }),
      },
      threadByHighlight: { h1: 't1' },
    })

    const t = useHighlightThreadsStore.getState().threads.t1
    expect(t?.turns[0]?.status).toBe('done')
    // The dead in-flight turn becomes cancelled but keeps its partial answer.
    expect(t?.turns[1]?.status).toBe('cancelled')
    expect(t?.turns[1]?.answer).toBe('partial')
  })
})

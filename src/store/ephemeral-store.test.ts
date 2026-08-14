// [STRAJK FORK] Close must keep the run; reopen must not start a new one.
// See xx-ephemeral-sessions.md.

import { beforeEach, describe, expect, it } from 'vitest'
import { useEphemeralStore, type EphemeralRun } from './ephemeral-store'

function makeRun(overrides: Partial<EphemeralRun> = {}): EphemeralRun {
  return {
    sessionId: 'session-1',
    prompt: 'red-team this',
    response: 'The approach will fail because…',
    status: 'done',
    startedAt: 1,
    updatedAt: 2,
    ...overrides,
  }
}

describe('ephemeral-store close / keep / reopen', () => {
  beforeEach(() => {
    useEphemeralStore.setState({
      runs: {},
      dismissed: {},
      presetMenuOpen: false,
    })
  })

  it('Close (keeps result) hides the panel without deleting the run', () => {
    const run = makeRun()
    useEphemeralStore.setState({ runs: { 'session-1': run } })

    useEphemeralStore.getState().dismissPanel('session-1')

    const state = useEphemeralStore.getState()
    expect(state.dismissed['session-1']).toBe(true)
    expect(state.runs['session-1']).toEqual(run)
  })

  it('showPanel reopens the same kept result', () => {
    const run = makeRun()
    useEphemeralStore.setState({
      runs: { 'session-1': run },
      dismissed: { 'session-1': true },
    })

    useEphemeralStore.getState().showPanel('session-1')

    const state = useEphemeralStore.getState()
    expect(state.dismissed['session-1']).toBe(false)
    expect(state.runs['session-1']).toEqual(run)
  })

  it('togglePanel closes then reopens the kept result', () => {
    useEphemeralStore.setState({ runs: { 'session-1': makeRun() } })

    useEphemeralStore.getState().togglePanel('session-1')
    expect(useEphemeralStore.getState().dismissed['session-1']).toBe(true)
    expect(useEphemeralStore.getState().runs['session-1']?.response).toBe(
      'The approach will fail because…'
    )

    useEphemeralStore.getState().togglePanel('session-1')
    expect(useEphemeralStore.getState().dismissed['session-1']).toBe(false)
    expect(useEphemeralStore.getState().runs['session-1']?.response).toBe(
      'The approach will fail because…'
    )
  })

  it('togglePanel is a no-op when this session has no run', () => {
    useEphemeralStore.getState().togglePanel('missing')
    expect(useEphemeralStore.getState().dismissed).toEqual({})
  })

  it('a run that finishes after Close still keeps the completed result', () => {
    useEphemeralStore.getState().startRun('session-1', 'where are we?')
    useEphemeralStore.getState().dismissPanel('session-1')

    useEphemeralStore.getState().completeRun('session-1', 'We decided X.')

    const state = useEphemeralStore.getState()
    expect(state.dismissed['session-1']).toBe(true)
    expect(state.runs['session-1']).toMatchObject({
      prompt: 'where are we?',
      response: 'We decided X.',
      status: 'done',
    })
  })

  it('Discard removes the run; firing a new prompt is the only way back', () => {
    useEphemeralStore.setState({
      runs: { 'session-1': makeRun() },
      dismissed: { 'session-1': true },
    })

    useEphemeralStore.getState().discardRun('session-1')

    const state = useEphemeralStore.getState()
    expect(state.runs['session-1']).toBeUndefined()
    expect(state.dismissed['session-1']).toBeUndefined()
  })

  it('hydrate restores a done run so Close-kept results survive restart', () => {
    const run = makeRun()
    useEphemeralStore.getState().hydrate({ runs: { 'session-1': run } })

    expect(useEphemeralStore.getState().runs['session-1']).toEqual(run)
  })
})

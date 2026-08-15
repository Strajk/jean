import { beforeEach, describe, expect, it } from 'vitest'
import userEvent from '@testing-library/user-event'
import { act, render, screen } from '@/test/test-utils'
import { useEphemeralStore } from '@/store/ephemeral-store'
import { EphemeralPanel } from './EphemeralPanel'

describe('EphemeralPanel Close (keeps result)', () => {
  beforeEach(() => {
    useEphemeralStore.setState({
      runs: {
        'session-1': {
          sessionId: 'session-1',
          prompt: 'red-team this',
          response: 'The approach will fail because…',
          status: 'done',
          startedAt: 1,
          updatedAt: 2,
        },
      },
      dismissed: {},
      presetMenuOpen: false,
    })
  })

  it('hides the panel on Close but keeps the result for later', async () => {
    const user = userEvent.setup()
    render(<EphemeralPanel activeSessionId="session-1" />)

    expect(screen.getByText('The approach will fail because…')).toBeVisible()

    await user.click(
      screen.getByRole('button', { name: 'Close ephemeral panel' })
    )

    expect(
      screen.queryByRole('dialog', { name: 'Ephemeral prompt result' })
    ).not.toBeInTheDocument()
    expect(useEphemeralStore.getState().runs['session-1']?.response).toBe(
      'The approach will fail because…'
    )
    expect(useEphemeralStore.getState().dismissed['session-1']).toBe(true)
  })

  it('shows the same kept result after Close then showPanel', async () => {
    const user = userEvent.setup()
    render(<EphemeralPanel activeSessionId="session-1" />)

    await user.click(
      screen.getByRole('button', { name: 'Close ephemeral panel' })
    )
    act(() => {
      useEphemeralStore.getState().showPanel('session-1')
    })

    expect(screen.getByText('The approach will fail because…')).toBeVisible()
    expect(screen.getByText('red-team this')).toBeVisible()
  })

  it('lets the prompt and answer be selected in the native app', () => {
    render(<EphemeralPanel activeSessionId="session-1" />)

    expect(screen.getByText('red-team this').parentElement).toHaveClass(
      'select-text',
      'cursor-text'
    )
    expect(
      screen.getByText('The approach will fail because…').closest(
        '.select-text.cursor-text'
      )
    ).toBeTruthy()
  })

  it('Discard removes the kept result', async () => {
    const user = userEvent.setup()
    render(<EphemeralPanel activeSessionId="session-1" />)

    await user.click(screen.getByRole('button', { name: 'Discard' }))

    expect(
      screen.queryByRole('dialog', { name: 'Ephemeral prompt result' })
    ).not.toBeInTheDocument()
    expect(useEphemeralStore.getState().runs['session-1']).toBeUndefined()
  })
})

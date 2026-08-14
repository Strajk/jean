import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test/test-utils'
import { useEphemeralStore } from '@/store/ephemeral-store'
import { EphemeralButton } from './EphemeralButton'

vi.mock('@/lib/transport', () => ({
  invoke: vi.fn().mockResolvedValue('ok'),
}))

describe('EphemeralButton kept result', () => {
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
      dismissed: { 'session-1': true },
      presetMenuOpen: false,
    })
  })

  it('offers Show last result after Close and reopens the kept run', async () => {
    const user = userEvent.setup()
    render(
      <EphemeralButton
        activeSessionId="session-1"
        activeWorktreePath="/tmp/wt"
        hasInputValue={false}
      />
    )

    await user.click(
      screen.getByRole('button', { name: 'Ephemeral prompt presets' })
    )
    await user.click(
      await screen.findByRole('menuitem', { name: /show last result/i })
    )

    expect(useEphemeralStore.getState().dismissed['session-1']).toBe(false)
    expect(useEphemeralStore.getState().runs['session-1']?.response).toBe(
      'The approach will fail because…'
    )
  })
})

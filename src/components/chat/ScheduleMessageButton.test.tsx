import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test/test-utils'
import { useChatStore } from '@/store/chat-store'
import { ScheduleMessageButton } from './ScheduleMessageButton'

const invokeMock = vi.fn()

vi.mock('@/lib/transport', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}))

describe('ScheduleMessageButton', () => {
  beforeEach(() => {
    invokeMock.mockReset()
    invokeMock.mockResolvedValue([])
    useChatStore.setState({
      inputDrafts: { 'session-1': 'check usage stats' },
    })
  })

  it('opens the schedule dialog with the composer draft', async () => {
    const user = userEvent.setup()
    render(
      <ScheduleMessageButton
        activeSessionId="session-1"
        worktreeId="wt-1"
        hasInputValue
      />
    )

    await user.click(screen.getByRole('button', { name: 'Schedule message' }))

    expect(
      await screen.findByRole('heading', { name: 'Schedule message' })
    ).toBeInTheDocument()
    expect(screen.getByDisplayValue('check usage stats')).toBeInTheDocument()
    expect(
      screen.getByText(/Skipped if the session is busy/i)
    ).toBeInTheDocument()
  })

  it('shows a count badge when the session already has schedules', async () => {
    invokeMock.mockResolvedValue([
      {
        id: 'sched-1',
        prompt: 'check usage stats',
        created_at_unix: 1,
        next_fire_at_unix: 2,
      },
    ])

    render(
      <ScheduleMessageButton
        activeSessionId="session-1"
        worktreeId="wt-1"
        hasInputValue={false}
      />
    )

    expect(await screen.findByText('1')).toBeInTheDocument()
  })
})

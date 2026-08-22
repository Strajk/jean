import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { act, render, screen } from '@/test/test-utils'
import { useWordingReviewStore } from '@/store/wording-review-store'
import { WordingReviewPanel } from './WordingReviewPanel'

const mocks = vi.hoisted(() => ({
  copyToClipboard: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock('@/lib/clipboard', () => ({
  copyToClipboard: mocks.copyToClipboard,
}))

vi.mock('sonner', () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}))

describe('WordingReviewPanel', () => {
  beforeEach(() => {
    mocks.copyToClipboard.mockReset()
    mocks.toastSuccess.mockReset()
    mocks.toastError.mockReset()
    mocks.copyToClipboard.mockResolvedValue(undefined)
    useWordingReviewStore.setState({
      runs: {
        'session-1': {
          sessionId: 'session-1',
          messageId: 'user-1',
          originalText: 'please look into this',
          critique: 'Too vague as a prompt.',
          variants: [
            {
              style: 'tightened',
              why: 'Names the file.',
              text: 'Fix the null crash in src/a.ts.',
            },
            {
              style: 'structured',
              why: 'Adds done-when.',
              text: 'Goal: fix the crash.\nDone when tests pass.',
            },
            {
              style: 'minimal',
              why: 'Shortest that still works.',
              text: 'Fix src/a.ts null crash.',
            },
          ],
          status: 'done',
          startedAt: 1,
          updatedAt: 2,
        },
      },
      dismissed: {},
    })
  })

  it('shows critique and three variants', () => {
    render(<WordingReviewPanel activeSessionId="session-1" />)

    expect(screen.getByText('Too vague as a prompt.')).toBeVisible()
    expect(screen.getByText('Tightened')).toBeVisible()
    expect(screen.getByText('Structured')).toBeVisible()
    expect(screen.getByText('Minimal')).toBeVisible()
    expect(screen.getByText('Fix the null crash in src/a.ts.')).toBeVisible()
  })

  it('Insert replaces the composer via prefill event', async () => {
    const user = userEvent.setup()
    const events: CustomEvent[] = []
    const handler = (e: Event) => events.push(e as CustomEvent)
    window.addEventListener('chat:prefill-input', handler)
    try {
      render(<WordingReviewPanel activeSessionId="session-1" />)
      await user.click(
        screen.getByRole('button', { name: 'Insert Tightened wording' })
      )
    } finally {
      window.removeEventListener('chat:prefill-input', handler)
    }

    expect(events).toHaveLength(1)
    expect(events[0]?.detail).toEqual({
      text: 'Fix the null crash in src/a.ts.',
      sessionId: 'session-1',
      send: false,
      replace: true,
    })
  })

  it('Copy copies the variant text', async () => {
    const user = userEvent.setup()
    render(<WordingReviewPanel activeSessionId="session-1" />)

    await user.click(
      screen.getByRole('button', { name: 'Copy Tightened wording' })
    )

    expect(mocks.copyToClipboard).toHaveBeenCalledWith(
      'Fix the null crash in src/a.ts.'
    )
  })

  it('Close keeps the result; Discard removes it', async () => {
    const user = userEvent.setup()
    render(<WordingReviewPanel activeSessionId="session-1" />)

    await user.click(
      screen.getByRole('button', { name: 'Close wording review' })
    )
    expect(
      screen.queryByRole('dialog', { name: 'Wording review' })
    ).not.toBeInTheDocument()
    expect(useWordingReviewStore.getState().runs['session-1']?.critique).toBe(
      'Too vague as a prompt.'
    )

    act(() => {
      useWordingReviewStore.getState().showPanel('session-1')
    })
    expect(screen.getByText('Too vague as a prompt.')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Discard' }))
    expect(useWordingReviewStore.getState().runs['session-1']).toBeUndefined()
  })
})

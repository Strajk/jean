import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@/test/test-utils'
import userEvent from '@testing-library/user-event'
import { MessageEditOverlay } from './MessageEditOverlay'

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock('@/lib/transport', () => ({
  invoke: mocks.invoke,
}))

vi.mock('sonner', () => ({
  toast: {
    error: mocks.toastError,
    success: vi.fn(),
  },
}))

describe('MessageEditOverlay', () => {
  beforeEach(() => {
    mocks.invoke.mockReset()
    mocks.toastError.mockReset()
  })

  it('saves the textarea and cancels without saving', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn()
    const onCancel = vi.fn()
    const onRevert = vi.fn()

    render(
      <MessageEditOverlay
        initialText="original"
        hasSavedOverlay={false}
        onSave={onSave}
        onCancel={onCancel}
        onRevert={onRevert}
      />
    )

    const textarea = screen.getByLabelText('Edit message')
    await user.clear(textarea)
    await user.type(textarea, 'shorter')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave).toHaveBeenCalledWith('shorter')

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
    expect(
      screen.queryByRole('button', { name: 'Revert' })
    ).not.toBeInTheDocument()
  })

  it('replaces the draft with a rewrite chip result', async () => {
    const user = userEvent.setup()
    mocks.invoke.mockResolvedValue('much shorter')

    render(
      <MessageEditOverlay
        initialText="a very long answer"
        hasSavedOverlay
        onSave={vi.fn()}
        onCancel={vi.fn()}
        onRevert={vi.fn()}
      />
    )

    await user.click(screen.getByRole('button', { name: 'Shorter' }))
    await waitFor(() => {
      expect(mocks.invoke).toHaveBeenCalledWith('rewrite_message_text', {
        text: 'a very long answer',
        instruction: expect.stringContaining('Make this shorter'),
      })
    })
    expect(screen.getByLabelText('Edit message')).toHaveValue('much shorter')
    expect(screen.getByRole('button', { name: 'Revert' })).toBeVisible()
  })
})

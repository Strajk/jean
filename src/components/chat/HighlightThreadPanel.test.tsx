import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test/test-utils'
import {
  useHighlightThreadsStore,
  type HighlightThread,
  type HighlightThreadPanelTarget,
} from '@/store/highlight-threads-store'
import { HighlightThreadPanel } from './HighlightThreadPanel'

const invoke = vi.fn()

vi.mock('@/lib/transport', () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}))

const target: HighlightThreadPanelTarget = {
  threadId: 't1',
  highlightId: 'h1',
  sessionId: 's1',
  quotedText: 'descriptor',
  x: 120,
  y: 80,
  isNew: false,
}

function makeThread(overrides: Partial<HighlightThread> = {}): HighlightThread {
  return {
    id: 't1',
    sessionId: 's1',
    highlightId: 'h1',
    quotedText: 'descriptor',
    turns: [{ prompt: 'descriptor?', answer: '', status: 'streaming' }],
    startedAt: 0,
    ...overrides,
  }
}

function openPanel(
  thread?: HighlightThread,
  targetOverrides: Partial<HighlightThreadPanelTarget> = {}
) {
  useHighlightThreadsStore.setState({
    threads: thread ? { [thread.id]: thread } : {},
    threadByHighlight: thread ? { [thread.highlightId]: thread.id } : {},
    activePanelTarget: { ...target, ...targetOverrides },
  })
}

describe('HighlightThreadPanel compact chrome', () => {
  beforeEach(() => {
    invoke.mockReset()
    invoke.mockResolvedValue(undefined)
    useHighlightThreadsStore.setState({
      threads: {},
      threadByHighlight: {},
      activePanelTarget: null,
    })
  })

  it('puts the selection in the header instead of a static title + quote block', () => {
    openPanel(undefined, { isNew: true })
    render(<HighlightThreadPanel />)

    const dialog = screen.getByRole('dialog', {
      name: 'Ask about highlighted text',
    })
    expect(dialog).toHaveTextContent('“descriptor”')
    expect(screen.queryByText('Ask about selection')).not.toBeInTheDocument()
    expect(screen.getByTitle('descriptor')).toHaveClass('truncate')
  })

  it('does not show a body Thinking row while the header spinner is up', () => {
    openPanel(makeThread())
    render(<HighlightThreadPanel />)

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeVisible()
    expect(screen.queryByText(/thinking/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^cancel$/i })).toBe(
      screen.getByRole('button', { name: 'Cancel' })
    )
  })

  it('cancels the in-flight turn when the header spinner is clicked', async () => {
    const user = userEvent.setup()
    openPanel(makeThread())
    render(<HighlightThreadPanel />)

    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(invoke).toHaveBeenCalledWith('cancel_highlight_thread', {
      threadId: 't1',
    })
    expect(
      useHighlightThreadsStore.getState().threads.t1?.turns[0]?.status
    ).toBe('cancelled')
  })

  it('uses a one-line unwrapped follow-up field after an answer settles', () => {
    openPanel(
      makeThread({
        turns: [
          {
            prompt: 'descriptor?',
            answer: 'A deployment descriptor.',
            status: 'done',
          },
        ],
      })
    )
    render(<HighlightThreadPanel />)

    const input = screen.getByPlaceholderText('Ask a follow-up…')
    expect(input).toHaveAttribute('rows', '1')
    expect(input).not.toHaveClass('border')
    expect(input).not.toHaveClass('rounded')
    expect(
      screen.queryByRole('button', { name: 'Cancel' })
    ).not.toBeInTheDocument()
  })
})

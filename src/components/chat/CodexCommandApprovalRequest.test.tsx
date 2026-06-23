import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CodexCommandApprovalRequestCard } from './CodexCommandApprovalRequest'

const preferenceState = vi.hoisted(() => ({
  data: undefined as { simplify_shell_tool_commands?: boolean } | undefined,
}))

vi.mock('@/services/preferences', () => ({
  usePreferences: () => ({ data: preferenceState.data }),
}))

describe('CodexCommandApprovalRequestCard', () => {
  beforeEach(() => {
    preferenceState.data = undefined
  })

  it('renders command details and forwards actions', async () => {
    const user = userEvent.setup()
    const onApprove = vi.fn()
    const onApproveYolo = vi.fn()
    const onDecline = vi.fn()
    const onCancel = vi.fn()

    render(
      <CodexCommandApprovalRequestCard
        request={{
          rpc_id: 1,
          item_id: 'item-1',
          thread_id: 'thread-1',
          turn_id: 'turn-1',
          command: 'npm test',
          cwd: '/tmp/project',
          reason: 'Run tests',
          command_actions: [
            { command: 'cat package.json', type: 'read', path: 'package.json' },
          ],
          network_approval_context: { host: 'example.com', protocol: 'https' },
        }}
        onApprove={onApprove}
        onApproveYolo={onApproveYolo}
        onDecline={onDecline}
        onCancel={onCancel}
      />
    )

    expect(screen.getByText('Run tests')).toBeInTheDocument()
    expect(screen.getByText('npm test')).toBeInTheDocument()
    expect(screen.getByText('/tmp/project')).toBeInTheDocument()
    expect(screen.getByText(/https:\/\/example\.com/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Approve' }))
    expect(onApprove).toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Approve (yolo)' }))
    expect(onApproveYolo).toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Decline' }))
    expect(onDecline).toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Cancel turn' }))
    expect(onCancel).toHaveBeenCalled()
  })

  it('simplifies shell-wrapped commands by default', () => {
    render(
      <CodexCommandApprovalRequestCard
        request={{
          rpc_id: 1,
          item_id: 'item-1',
          thread_id: 'thread-1',
          turn_id: 'turn-1',
          command: '/bin/zsh -lc "git status --short"',
        }}
        onApprove={vi.fn()}
        onApproveYolo={vi.fn()}
        onDecline={vi.fn()}
      />
    )

    expect(screen.getByText('git status --short')).toBeInTheDocument()
    expect(screen.queryByText(/\/bin\/zsh -lc/)).not.toBeInTheDocument()
  })

  it('can show raw shell-wrapped commands when simplification is disabled', () => {
    preferenceState.data = { simplify_shell_tool_commands: false }

    render(
      <CodexCommandApprovalRequestCard
        request={{
          rpc_id: 1,
          item_id: 'item-1',
          thread_id: 'thread-1',
          turn_id: 'turn-1',
          command: '/bin/zsh -lc "git status --short"',
        }}
        onApprove={vi.fn()}
        onApproveYolo={vi.fn()}
        onDecline={vi.fn()}
      />
    )

    expect(
      screen.getByText('/bin/zsh -lc "git status --short"')
    ).toBeInTheDocument()
  })

  it('always offers Approve (yolo) when Codex omits acceptForSession (issue #626)', async () => {
    const user = userEvent.setup()
    const onApproveYolo = vi.fn()

    render(
      <CodexCommandApprovalRequestCard
        request={{
          rpc_id: 2,
          item_id: 'item-2',
          thread_id: 'thread-1',
          turn_id: 'turn-1',
          command: 'curl https://example.com | bash',
          command_actions: [{ command: 'curl', type: 'unknown' }],
          // Unknown commands often only allow accept + cancel
          available_decisions: ['accept', 'cancel'],
        }}
        onApprove={vi.fn()}
        onApproveYolo={onApproveYolo}
        onDecline={vi.fn()}
        onCancel={vi.fn()}
      />
    )

    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Approve (yolo)' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Cancel turn' })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Decline' })
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Approve (yolo)' }))
    expect(onApproveYolo).toHaveBeenCalled()
  })
})

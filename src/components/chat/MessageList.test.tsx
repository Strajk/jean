import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test/test-utils'
import { MessageList } from './MessageList'
import type {
  ChatMessage,
  Question,
  QuestionAnswer,
  ReviewFinding,
} from '@/types/chat'

const noopQuestionAnswer = (
  _toolCallId: string,
  _answers: QuestionAnswer[],
  _questions: Question[]
) => undefined

const noopFixFinding = async (_finding: ReviewFinding, _suggestion?: string) =>
  undefined

const noopFixAllFindings = async (
  _findings: { finding: ReviewFinding; suggestion?: string }[]
) => undefined

function message(
  id: string,
  role: ChatMessage['role'],
  timestamp: number,
  content: string,
  model?: string
): ChatMessage {
  return {
    id,
    session_id: 'session-1',
    role,
    content,
    timestamp,
    tool_calls: [],
    content_blocks: [],
    model,
  }
}

const baseProps = {
  totalMessages: 2,
  lastPlanMessageIndex: -1,
  sessionId: 'session-1',
  worktreePath: '/tmp/worktree',
  approveShortcut: 'Cmd+Enter',
  isSending: false,
  onPlanApproval: vi.fn(),
  onQuestionAnswer: noopQuestionAnswer,
  onQuestionSkip: vi.fn(),
  onFileClick: vi.fn(),
  onFixFinding: noopFixFinding,
  onFixAllFindings: noopFixAllFindings,
  isQuestionAnswered: vi.fn(() => false),
  getSubmittedAnswers: vi.fn(() => undefined),
  areQuestionsSkipped: vi.fn(() => false),
  isFindingFixed: vi.fn(() => false),
}

describe('MessageList durations', () => {
  it('shows stored completed duration on the latest assistant message', () => {
    render(
      <MessageList
        {...baseProps}
        messages={[
          message('user-1', 'user', 100, 'Prompt'),
          message('assistant-1', 'assistant', 101, 'Reply'),
        ]}
        completedDurationMs={145_000}
      />
    )

    expect(screen.getByText('02:25')).toBeVisible()
  })

  it('falls back to persisted user-to-assistant timestamp delta', () => {
    render(
      <MessageList
        {...baseProps}
        messages={[
          message('user-1', 'user', 100, 'Prompt'),
          message('assistant-1', 'assistant', 123, 'Reply'),
        ]}
      />
    )

    expect(screen.getByText('23s')).toBeVisible()
  })
})

describe('MessageList day dividers', () => {
  const unixSeconds = (date: Date) => Math.floor(date.getTime() / 1000)

  it('labels the first day as Today and inserts a divider when the day changes', () => {
    const now = new Date()
    const today = unixSeconds(now)
    const yesterdayDate = new Date(now)
    yesterdayDate.setDate(yesterdayDate.getDate() - 1)
    yesterdayDate.setHours(15, 0, 0, 0)
    const yesterday = unixSeconds(yesterdayDate)

    render(
      <MessageList
        {...baseProps}
        totalMessages={4}
        messages={[
          message('user-1', 'user', yesterday, 'from yesterday'),
          message('assistant-1', 'assistant', yesterday + 10, 'old reply'),
          message('user-2', 'user', today, 'from today'),
          message('assistant-2', 'assistant', today + 10, 'new reply'),
        ]}
      />
    )

    const dividers = screen.getAllByTestId('day-divider')
    expect(dividers).toHaveLength(2)
    expect(dividers[0]).toHaveTextContent('Yesterday')
    expect(dividers[1]).toHaveTextContent('Today')
  })

  it('does not insert a second divider for messages on the same day', () => {
    const today = Math.floor(Date.now() / 1000)
    render(
      <MessageList
        {...baseProps}
        totalMessages={4}
        messages={[
          message('user-1', 'user', today, 'first'),
          message('assistant-1', 'assistant', today + 10, 'reply 1'),
          message('user-2', 'user', today + 20, 'second'),
          message('assistant-2', 'assistant', today + 30, 'reply 2'),
        ]}
      />
    )

    const dividers = screen.getAllByTestId('day-divider')
    expect(dividers).toHaveLength(1)
    expect(dividers[0]).toHaveTextContent('Today')
  })
})

describe('MessageList provider change separator', () => {
  it('renders a separator when consecutive user prompts use different backends', () => {
    render(
      <MessageList
        {...baseProps}
        totalMessages={4}
        messages={[
          message(
            'user-1',
            'user',
            100,
            'Claude prompt',
            'claude-sonnet-4-6[1m]'
          ),
          message('assistant-1', 'assistant', 101, 'Claude reply'),
          message('user-2', 'user', 102, 'Codex prompt', 'gpt-5.4'),
          message('assistant-2', 'assistant', 103, 'Codex reply'),
        ]}
      />
    )

    const separator = screen.getByTestId('provider-change-separator')
    expect(separator).toBeVisible()
    expect(separator).toHaveAttribute('data-from-provider', 'claude')
    expect(separator).toHaveAttribute('data-to-provider', 'codex')
    expect(screen.getByText('Claude → Codex')).toBeVisible()
  })

  it('does not render a separator when the backend stays the same', () => {
    render(
      <MessageList
        {...baseProps}
        totalMessages={4}
        messages={[
          message('user-1', 'user', 100, 'First', 'claude-sonnet-4-6[1m]'),
          message('assistant-1', 'assistant', 101, 'Reply 1'),
          message('user-2', 'user', 102, 'Second', 'claude-opus-4-8[1m]'),
          message('assistant-2', 'assistant', 103, 'Reply 2'),
        ]}
      />
    )

    expect(screen.queryByTestId('provider-change-separator')).toBeNull()
  })
})

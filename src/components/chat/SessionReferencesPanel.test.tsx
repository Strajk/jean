import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { chatQueryKeys, useSessionTranscript } from '@/services/chat'
import type * as ChatService from '@/services/chat'
import { useChatStore } from '@/store/chat-store'
import { useUIStore } from '@/store/ui-store'
import type { ChatMessage, Session } from '@/types/chat'
import { SessionReferencesPanel } from './SessionReferencesPanel'
import { REFERENCES_JUMP_EVENT } from './session-references'

const copyToClipboard = vi.fn().mockResolvedValue(undefined)

vi.mock('@/lib/clipboard', () => ({
  copyToClipboard: (...args: unknown[]) => copyToClipboard(...args),
}))

vi.mock('@/services/chat', async importOriginal => {
  const actual = await importOriginal<typeof ChatService>()
  return {
    ...actual,
    useSessionTranscript: vi.fn(() => ({
      data: undefined,
      isFetching: false,
    })),
  }
})

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

function message(
  partial: Pick<ChatMessage, 'id' | 'role' | 'content'>
): ChatMessage {
  return {
    session_id: 'session-1',
    timestamp: 1,
    tool_calls: [],
    ...partial,
  }
}

function sessionWithMessages(messages: ChatMessage[]): Session {
  return {
    id: 'session-1',
    name: 'Test',
    order: 0,
    created_at: 1,
    updated_at: 1,
    messages,
  }
}

function renderPanel(session: Session | null) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  if (session) {
    queryClient.setQueryData(chatQueryKeys.session(session.id), session)
  }
  return render(
    <QueryClientProvider client={queryClient}>
      <SessionReferencesPanel />
    </QueryClientProvider>
  )
}

describe('SessionReferencesPanel', () => {
  beforeEach(() => {
    copyToClipboard.mockClear()
    useUIStore.setState({
      referencesPanelOpen: true,
      sessionChatModalOpen: false,
      sessionChatModalWorktreeId: null,
    })
    useChatStore.setState({
      activeWorktreeId: 'wt-1',
      activeWorktreePath: '/tmp/wt',
      worktreePaths: { 'wt-1': '/tmp/wt' },
      activeSessionIds: { 'wt-1': 'session-1' },
    })
    vi.mocked(useSessionTranscript).mockReturnValue({
      data: undefined,
      isFetching: false,
    } as ReturnType<typeof useSessionTranscript>)
  })

  it('groups loaded-session links by host', () => {
    renderPanel(
      sessionWithMessages([
        message({
          id: 'u1',
          role: 'user',
          content:
            'See [the MR](https://gitlab.com/acme/app/-/merge_requests/9) and https://kiwi.slack.com/archives/C1/p1',
        }),
      ])
    )

    expect(screen.getByRole('heading', { name: 'gitlab.com' })).toBeVisible()
    expect(
      screen.getByRole('heading', { name: 'kiwi.slack.com' })
    ).toBeVisible()
    expect(screen.getByRole('link', { name: /the MR/ })).toHaveAttribute(
      'href',
      'https://gitlab.com/acme/app/-/merge_requests/9'
    )
    expect(screen.getByText(/2 unique links/)).toBeVisible()
  })

  it('jumps to the first mention from the row action', async () => {
    const user = userEvent.setup()
    const jumps: string[] = []
    const listener = (event: Event) => {
      jumps.push((event as CustomEvent<{ messageId: string }>).detail.messageId)
    }
    window.addEventListener(REFERENCES_JUMP_EVENT, listener)

    renderPanel(
      sessionWithMessages([
        message({
          id: 'u1',
          role: 'user',
          content: 'https://docs.example/guide',
        }),
      ])
    )

    await user.click(
      screen.getByRole('button', {
        name: 'Jump to first mention of /guide',
      })
    )
    window.removeEventListener(REFERENCES_JUMP_EVENT, listener)
    expect(jumps).toEqual(['u1'])
  })

  it('copies every unique URL', async () => {
    const user = userEvent.setup()
    renderPanel(
      sessionWithMessages([
        message({
          id: 'u1',
          role: 'user',
          content: 'https://a.example/one https://b.example/two',
        }),
      ])
    )

    await user.click(screen.getByRole('button', { name: 'Copy all URLs' }))
    expect(copyToClipboard).toHaveBeenCalledWith(
      'https://a.example/one\nhttps://b.example/two'
    )
  })

  it('includes links from older runs that are not in the live chat window', () => {
    vi.mocked(useSessionTranscript).mockReturnValue({
      data: sessionWithMessages([
        message({
          id: 'old',
          role: 'user',
          content: 'https://gitlab.com/acme/app/-/merge_requests/1',
        }),
      ]),
      isFetching: false,
    } as ReturnType<typeof useSessionTranscript>)

    renderPanel(
      sessionWithMessages([
        message({
          id: 'live',
          role: 'assistant',
          content: 'https://kiwi.slack.com/archives/C1/p1',
        }),
      ])
    )

    expect(screen.getByRole('heading', { name: 'gitlab.com' })).toBeVisible()
    expect(
      screen.getByRole('heading', { name: 'kiwi.slack.com' })
    ).toBeVisible()
    expect(screen.getByText(/2 unique links/)).toBeVisible()
  })

  it('asks the user to open a session when none is active', () => {
    useChatStore.setState({
      activeWorktreeId: null,
      activeSessionIds: {},
    })
    renderPanel(null)
    expect(screen.getByText('Open a session to see its links.')).toBeVisible()
  })
})

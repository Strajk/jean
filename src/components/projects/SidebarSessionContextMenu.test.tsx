import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { chatQueryKeys } from '@/services/chat'
import type {
  AllSessionsResponse,
  Session,
  WorktreeSessions,
} from '@/types/chat'
import type { SessionCardData } from '@/components/chat/session-card-utils'
import { SidebarSessionContextMenu } from './SidebarSessionContextMenu'

const invokeMock = vi.fn()
const setSessionReviewingMock = vi.fn()
const setActiveSessionMock = vi.fn()

vi.mock('@/lib/transport', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}))

vi.mock('@/services/projects', () => ({
  useWorktree: () => ({ data: { path: '/repo' } }),
}))

vi.mock('@/store/chat-store', () => ({
  useChatStore: {
    getState: () => ({
      reviewingSessions: {},
      setSessionReviewing: setSessionReviewingMock,
      setActiveSession: setActiveSessionMock,
      setSessionStatusOverride: vi.fn(),
    }),
  },
}))

vi.mock('@/lib/clipboard', () => ({
  copyToClipboard: vi.fn(),
}))

vi.mock('@/components/ui/context-menu', () => ({
  ContextMenu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ContextMenuTrigger: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
  ContextMenuContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  ContextMenuItem: ({
    children,
    onSelect,
    disabled,
  }: {
    children: ReactNode
    onSelect?: () => void
    disabled?: boolean
  }) => (
    <button type="button" disabled={disabled} onClick={onSelect}>
      {children}
    </button>
  ),
  ContextMenuSeparator: () => <hr />,
  ContextMenuSub: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  ContextMenuSubTrigger: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  ContextMenuSubContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
}))

function session(overrides: Partial<Session> = {}): Session {
  return {
    id: 'session-1',
    name: 'Session one',
    order: 0,
    created_at: 1,
    updated_at: 2_000,
    last_opened_at: 3_000,
    messages: [],
    backend: 'claude',
    archived_at: undefined,
    last_run_status: 'completed',
    waiting_for_input: false,
    waiting_for_input_type: null,
    is_reviewing: false,
    ...overrides,
  } as Session
}

function card(sessionData: Session): SessionCardData {
  return {
    session: sessionData,
    status: 'completed',
    executionMode: 'build',
    isSending: false,
    isWaiting: false,
    hasExitPlanMode: false,
    hasQuestion: false,
    hasPermissionDenials: false,
    permissionDenialCount: 0,
    planFilePath: null,
    planContent: null,
    pendingPlanMessageId: null,
    label: null,
    recapDigest: null,
    automaticStatus: 'completed',
    statusOverride: null,
  }
}

function renderMenu(sessionData: Session, extras: Session[] = []) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const listed = [sessionData, ...extras]
  const worktreeSessions: WorktreeSessions = {
    worktree_id: 'worktree-1',
    active_session_id: null,
    version: 2,
    sessions: listed,
  }
  const allSessions: AllSessionsResponse = {
    entries: [
      {
        project_id: 'project-1',
        project_name: 'Project',
        worktree_id: 'worktree-1',
        worktree_name: 'Worktree',
        worktree_path: '/repo',
        sessions: listed,
      },
    ],
  }

  queryClient.setQueryData(
    chatQueryKeys.sessions('worktree-1'),
    worktreeSessions
  )
  queryClient.setQueryData(['all-sessions'], allSessions)

  render(
    <QueryClientProvider client={queryClient}>
      <SidebarSessionContextMenu
        card={card(sessionData)}
        worktreeId="worktree-1"
        worktreePath="/repo"
        onArchive={vi.fn()}
        onDelete={vi.fn()}
        onLabelOpen={vi.fn()}
        onSessionSelect={vi.fn()}
      >
        <div>Session row</div>
      </SidebarSessionContextMenu>
    </QueryClientProvider>
  )

  return queryClient
}

describe('SidebarSessionContextMenu unread actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    invokeMock.mockResolvedValue(undefined)
  })

  it('can mark a previously opened actionable session unread again', async () => {
    const queryClient = renderMenu(session())

    await userEvent.click(
      screen.getByRole('button', { name: /mark as unread/i })
    )

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith('clear_session_last_opened', {
        sessionId: 'session-1',
      })
    })

    const cached = queryClient.getQueryData<WorktreeSessions>(
      chatQueryKeys.sessions('worktree-1')
    )
    expect(cached?.sessions[0]?.last_opened_at).toBeUndefined()
  })

  it('can mark an unread actionable session read', async () => {
    const queryClient = renderMenu(session({ last_opened_at: 1_000 }))

    await userEvent.click(screen.getByRole('button', { name: /mark as read/i }))

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith('set_session_last_opened', {
        sessionId: 'session-1',
      })
    })

    const cached = queryClient.getQueryData<WorktreeSessions>(
      chatQueryKeys.sessions('worktree-1')
    )
    expect(cached?.sessions[0]?.last_opened_at).toBeGreaterThan(0)
  })
})

describe('SidebarSessionContextMenu open original', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    invokeMock.mockResolvedValue(undefined)
  })

  it('hides Open original session on a root session', () => {
    renderMenu(session())
    expect(
      screen.queryByRole('button', { name: /open original session/i })
    ).not.toBeInTheDocument()
  })

  it('opens the parent when the fork is next to it', async () => {
    const parent = session({ id: 'parent-1', name: 'Camilla Verza check-in' })
    const fork = session({
      id: 'fork-1',
      name: 'Camilla Verza check-in (fork)',
      forked_from_session_id: 'parent-1',
    })
    renderMenu(fork, [parent])

    await userEvent.click(
      screen.getByRole('button', { name: /open original session/i })
    )

    expect(setActiveSessionMock).toHaveBeenCalledWith('worktree-1', 'parent-1')
    expect(invokeMock).not.toHaveBeenCalledWith(
      'unarchive_session',
      expect.anything()
    )
  })

  it('restores an archived parent into the live cache before switching', async () => {
    const parent = session({
      id: 'parent-1',
      name: 'Camilla Verza check-in',
    })
    const fork = session({
      id: 'fork-1',
      name: 'Camilla Verza check-in (fork)',
      forked_from_session_id: 'parent-1',
    })
    invokeMock.mockResolvedValue(parent)
    const queryClient = renderMenu(fork)

    await userEvent.click(
      screen.getByRole('button', { name: /open original session/i })
    )

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith('unarchive_session', {
        worktreeId: 'worktree-1',
        worktreePath: '/repo',
        sessionId: 'parent-1',
      })
    })
    const cached = queryClient.getQueryData<WorktreeSessions>(
      chatQueryKeys.sessions('worktree-1')
    )
    expect(cached?.sessions.map(s => s.id)).toEqual(['parent-1', 'fork-1'])
    expect(setActiveSessionMock).toHaveBeenCalledWith('worktree-1', 'parent-1')
  })

  it('stays on the fork when restoring the original fails', async () => {
    const fork = session({
      id: 'fork-1',
      name: 'Camilla Verza check-in (fork)',
      forked_from_session_id: 'parent-1',
    })
    invokeMock.mockRejectedValue(new Error('not found'))
    renderMenu(fork)

    await userEvent.click(
      screen.getByRole('button', { name: /open original session/i })
    )

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith('unarchive_session', {
        worktreeId: 'worktree-1',
        worktreePath: '/repo',
        sessionId: 'parent-1',
      })
    })
    expect(setActiveSessionMock).not.toHaveBeenCalled()
  })
})

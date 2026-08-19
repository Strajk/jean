import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AllSessionsResponse, Session } from '@/types/chat'
import { UnreadBell } from './UnreadBell'

// [STRAJK FORK] UnreadBell is now a trigger-only titlebar badge: the actual list
// lives in the unified session picker (Finished tab). These tests cover the
// trigger contract — badge/label, shortcut hint gating, single-unread fast path,
// and opening the unified dialog when there is more than one unread session.

let allSessions: AllSessionsResponse
let unreadCount = 2

vi.mock('@/services/chat', () => ({
  useAllSessions: () => ({ data: allSessions, isLoading: false }),
}))

vi.mock('./useUnreadCount', () => ({
  useUnreadCount: () => unreadCount,
}))

vi.mock('@/hooks/use-mobile', () => ({
  useIsMobile: () =>
    (globalThis as typeof globalThis & { __JEAN_TEST_IS_MOBILE__?: boolean })
      .__JEAN_TEST_IS_MOBILE__ ?? false,
}))

vi.mock('@/lib/environment', async importOriginal => ({
  ...(await importOriginal()),
  isNativeApp: () =>
    (globalThis as typeof globalThis & { __JEAN_TEST_IS_NATIVE__?: boolean })
      .__JEAN_TEST_IS_NATIVE__ ?? true,
}))

const selectProjectMock = vi.fn()
vi.mock('@/store/projects-store', () => ({
  useProjectsStore: {
    getState: () => ({
      selectedProjectId: 'project-1',
      selectProject: selectProjectMock,
    }),
  },
}))

const setActiveSessionMock = vi.fn()
const clearActiveWorktreeMock = vi.fn()
const setLastOpenedForProjectMock = vi.fn()
vi.mock('@/store/chat-store', () => ({
  useChatStore: {
    getState: () => ({
      setActiveSession: setActiveSessionMock,
      clearActiveWorktree: clearActiveWorktreeMock,
      setLastOpenedForProject: setLastOpenedForProjectMock,
    }),
  },
}))

const setSessionPickerModeMock = vi.fn()
const setSessionHistoryOpenMock = vi.fn()
const markWorktreeForAutoOpenSessionMock = vi.fn()
vi.mock('@/store/ui-store', () => ({
  useUIStore: {
    getState: () => ({
      setSessionPickerMode: setSessionPickerModeMock,
      setSessionHistoryOpen: setSessionHistoryOpenMock,
      markWorktreeForAutoOpenSession: markWorktreeForAutoOpenSessionMock,
    }),
  },
}))

function session(overrides: Partial<Session>): Session {
  return {
    id: 'session-1',
    worktree_id: 'worktree-1',
    name: 'Session one',
    created_at: 1,
    updated_at: 2_000,
    last_opened_at: 1_000,
    messages: [],
    archived_at: null,
    backend: 'claude',
    backend_session_id: null,
    claude_session_id: null,
    codex_session_id: null,
    cursor_session_id: null,
    opencode_session_id: null,
    last_run_status: 'completed',
    waiting_for_input: false,
    waiting_for_input_type: null,
    is_reviewing: false,
    ...overrides,
  } as Session
}

function renderWithQueryClient(children: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
}

function twoUnread(): AllSessionsResponse {
  return {
    entries: [
      {
        project_id: 'project-1',
        project_name: 'Jean',
        worktree_id: 'worktree-1',
        worktree_name: 'main',
        worktree_path: '/repo',
        sessions: [
          session({ id: 'session-1', name: 'Session one', updated_at: 2_000 }),
          session({ id: 'session-2', name: 'Session two', updated_at: 1_900 }),
        ],
      },
    ],
  }
}

describe('UnreadBell', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ;(
      globalThis as typeof globalThis & { __JEAN_TEST_IS_MOBILE__?: boolean }
    ).__JEAN_TEST_IS_MOBILE__ = false
    ;(
      globalThis as typeof globalThis & { __JEAN_TEST_IS_NATIVE__?: boolean }
    ).__JEAN_TEST_IS_NATIVE__ = true
    unreadCount = 2
    allSessions = twoUnread()
  })

  it('renders a count-only badge labeled as finished sessions', () => {
    renderWithQueryClient(<UnreadBell />)

    const trigger = screen.getByRole('button', { name: /2 finished sessions/i })
    expect(trigger).toHaveTextContent('2')
    expect(trigger).not.toHaveTextContent(/finished/i)
    expect(
      screen.queryByText(/(?:⌘|⌃|Ctrl) \+ (?:⇧|Shift) \+ F/i)
    ).not.toBeInTheDocument()
  })

  it('opens the unified picker on the Finished tab when there are multiple unread', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<UnreadBell />)

    await user.click(
      screen.getByRole('button', { name: /2 finished sessions/i })
    )

    expect(setSessionPickerModeMock).toHaveBeenCalledWith('finished')
    expect(setSessionHistoryOpenMock).toHaveBeenCalledWith(true)
    // Multiple unread → does not navigate directly.
    expect(setActiveSessionMock).not.toHaveBeenCalled()
  })

  it('navigates straight to the session when exactly one is unread', async () => {
    unreadCount = 1
    allSessions = {
      entries: [
        {
          project_id: 'project-1',
          project_name: 'Jean',
          worktree_id: 'worktree-1',
          worktree_name: 'main',
          worktree_path: '/repo',
          sessions: [
            session({
              id: 'session-1',
              name: 'Session one',
              updated_at: 2_000,
            }),
          ],
        },
      ],
    }
    const user = userEvent.setup()
    renderWithQueryClient(<UnreadBell />)

    await user.click(
      screen.getByRole('button', { name: /1 finished session/i })
    )

    // Fast path: navigate directly, do not open the dialog.
    expect(setActiveSessionMock).toHaveBeenCalledWith('worktree-1', 'session-1')
    expect(setSessionHistoryOpenMock).not.toHaveBeenCalled()
  })

  it('hides the shortcut hint from the visible badge in web access', () => {
    ;(
      globalThis as typeof globalThis & { __JEAN_TEST_IS_NATIVE__?: boolean }
    ).__JEAN_TEST_IS_NATIVE__ = false

    renderWithQueryClient(<UnreadBell />)

    expect(
      screen.queryByText(/(?:⌘|⌃|Ctrl) \+ (?:⇧|Shift) \+ F/i)
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /2 finished sessions/i })
    ).toHaveTextContent('2')
  })

  it('shows only the count (no "finished sessions" label) on mobile', () => {
    ;(
      globalThis as typeof globalThis & { __JEAN_TEST_IS_MOBILE__?: boolean }
    ).__JEAN_TEST_IS_MOBILE__ = true

    renderWithQueryClient(<UnreadBell />)

    expect(screen.queryByText(/finished session/i)).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /2 finished sessions/i })
    ).toHaveTextContent('2')
  })

  it('renders nothing when there are no unread sessions', () => {
    unreadCount = 0
    renderWithQueryClient(<UnreadBell />)

    expect(screen.queryByRole('button')).toBeNull()
  })
})

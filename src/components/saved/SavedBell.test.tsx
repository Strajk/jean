import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AllSessionsResponse, Session } from '@/types/chat'
import { SavedBell } from './SavedBell'

let allSessions: AllSessionsResponse
let savedCount = 2

vi.mock('@/services/chat', () => ({
  useAllSessions: () => ({ data: allSessions, isLoading: false }),
}))

vi.mock('./useSavedCount', () => ({
  useSavedCount: () => savedCount,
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
    last_opened_at: 3_000,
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
    saved_at: 4_000,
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

function twoSaved(): AllSessionsResponse {
  return {
    entries: [
      {
        project_id: 'project-1',
        project_name: 'Jean',
        worktree_id: 'worktree-1',
        worktree_name: 'main',
        worktree_path: '/repo',
        sessions: [
          session({ id: 'session-1', name: 'Session one' }),
          session({ id: 'session-2', name: 'Session two' }),
        ],
      },
    ],
  }
}

describe('SavedBell', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ;(
      globalThis as typeof globalThis & { __JEAN_TEST_IS_MOBILE__?: boolean }
    ).__JEAN_TEST_IS_MOBILE__ = false
    ;(
      globalThis as typeof globalThis & { __JEAN_TEST_IS_NATIVE__?: boolean }
    ).__JEAN_TEST_IS_NATIVE__ = true
    savedCount = 2
    allSessions = twoSaved()
  })

  it('renders a bookmark badge labeled as saved sessions', () => {
    renderWithQueryClient(<SavedBell />)

    const trigger = screen.getByRole('button', { name: /2 saved sessions/i })
    expect(trigger).toHaveTextContent('2')
    expect(trigger).not.toHaveTextContent(/saved/i)
  })

  it('opens the unified picker on the Saved tab when there are multiple saved', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<SavedBell />)

    await user.click(screen.getByRole('button', { name: /2 saved sessions/i }))

    expect(setSessionPickerModeMock).toHaveBeenCalledWith('saved')
    expect(setSessionHistoryOpenMock).toHaveBeenCalledWith(true)
    expect(setActiveSessionMock).not.toHaveBeenCalled()
  })

  it('navigates straight to the session when exactly one is saved', async () => {
    savedCount = 1
    allSessions = {
      entries: [
        {
          project_id: 'project-1',
          project_name: 'Jean',
          worktree_id: 'worktree-1',
          worktree_name: 'main',
          worktree_path: '/repo',
          sessions: [session({ id: 'session-1', name: 'Session one' })],
        },
      ],
    }
    const user = userEvent.setup()
    renderWithQueryClient(<SavedBell />)

    await user.click(screen.getByRole('button', { name: /1 saved session/i }))

    expect(setActiveSessionMock).toHaveBeenCalledWith('worktree-1', 'session-1')
    expect(setSessionHistoryOpenMock).not.toHaveBeenCalled()
  })

  it('renders nothing when there are no saved sessions', () => {
    savedCount = 0
    renderWithQueryClient(<SavedBell />)

    expect(screen.queryByRole('button')).toBeNull()
  })
})

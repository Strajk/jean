// [strajk-fork] Tests for the AI session search palette.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AllSessionsResponse, Session } from '@/types/chat'
import { AiSessionPalette } from './AiSessionPalette'

const {
  invokeMock,
  selectProjectMock,
  setActiveSessionMock,
  clearActiveWorktreeMock,
  setLastOpenedForProjectMock,
  setAiSessionPaletteOpenMock,
  markWorktreeForAutoOpenSessionMock,
} = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  selectProjectMock: vi.fn(),
  setActiveSessionMock: vi.fn(),
  clearActiveWorktreeMock: vi.fn(),
  setLastOpenedForProjectMock: vi.fn(),
  setAiSessionPaletteOpenMock: vi.fn(),
  markWorktreeForAutoOpenSessionMock: vi.fn(),
}))

let allSessions: AllSessionsResponse

vi.mock('@/lib/transport', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}))

vi.mock('@/services/chat', () => ({
  useAllSessions: () => ({ data: allSessions, isLoading: false }),
}))

vi.mock('@/store/projects-store', () => ({
  useProjectsStore: {
    getState: () => ({
      selectedProjectId: 'project-1',
      selectProject: selectProjectMock,
    }),
  },
}))

vi.mock('@/store/chat-store', () => ({
  useChatStore: {
    getState: () => ({
      setActiveSession: setActiveSessionMock,
      clearActiveWorktree: clearActiveWorktreeMock,
      setLastOpenedForProject: setLastOpenedForProjectMock,
    }),
  },
}))

vi.mock('@/store/ui-store', () => {
  const getState = () => ({
    aiSessionPaletteOpen: true,
    setAiSessionPaletteOpen: setAiSessionPaletteOpenMock,
    markWorktreeForAutoOpenSession: markWorktreeForAutoOpenSessionMock,
  })
  const useUIStore = Object.assign(
    (selector: (s: ReturnType<typeof getState>) => unknown) =>
      selector(getState()),
    { getState }
  )
  return { useUIStore }
})

function session(overrides: Partial<Session>): Session {
  return {
    id: 'session-1',
    name: 'Session one',
    created_at: 1,
    updated_at: 2_000,
    messages: [],
    archived_at: null,
    backend: 'claude',
    ...overrides,
  } as unknown as Session
}

function renderWithQueryClient(children: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
}

describe('AiSessionPalette', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    allSessions = {
      entries: [
        {
          project_id: 'project-1',
          project_name: 'Jean',
          worktree_id: 'worktree-1',
          worktree_name: 'main',
          worktree_path: '/repo',
          sessions: [
            session({ id: 'session-1', name: 'Auth refactor' }),
            session({ id: 'session-2', name: 'Random title' }),
          ],
        },
      ],
    }
  })

  it('searches on Enter and renders AI-ranked results with reasons', async () => {
    const user = userEvent.setup()
    invokeMock.mockResolvedValue({
      matches: [
        { session_id: 'session-2', score: 88, reason: 'about jean followups' },
        { session_id: 'session-1', score: 30, reason: 'tangential' },
      ],
    })

    renderWithQueryClient(<AiSessionPalette />)

    await user.type(
      screen.getByLabelText('Session description'),
      'jean followups'
    )
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith('search_sessions_ai', {
        description: 'jean followups',
      })
    })

    // Both mapped results render; the higher-scored one shows its reason.
    expect(await screen.findByText('Random title')).toBeInTheDocument()
    expect(screen.getByText('Auth refactor')).toBeInTheDocument()
    expect(screen.getByText('88%')).toBeInTheDocument()
    expect(screen.getByText(/about jean followups/)).toBeInTheDocument()
  })

  it('navigates to the selected session and closes', async () => {
    const user = userEvent.setup()
    invokeMock.mockResolvedValue({
      matches: [{ session_id: 'session-2', score: 88, reason: 'match' }],
    })

    renderWithQueryClient(<AiSessionPalette />)

    await user.type(screen.getByLabelText('Session description'), 'anything')
    await user.keyboard('{Enter}')

    const result = await screen.findByText('Random title')
    await user.click(result)

    expect(clearActiveWorktreeMock).toHaveBeenCalled()
    expect(setActiveSessionMock).toHaveBeenCalledWith('worktree-1', 'session-2')
    expect(markWorktreeForAutoOpenSessionMock).toHaveBeenCalledWith(
      'worktree-1',
      'session-2'
    )
    expect(setAiSessionPaletteOpenMock).toHaveBeenCalledWith(false)
  })

  it('discloses the ranking signal and a truncated corpus', async () => {
    const user = userEvent.setup()
    invokeMock.mockResolvedValue({
      matches: [{ session_id: 'session-1', score: 70, reason: 'match' }],
      searched_count: 400,
      total_count: 812,
    })

    renderWithQueryClient(<AiSessionPalette />)

    // The ranking-signal caveat is visible before searching too.
    expect(screen.getByText(/message contents aren’t read/)).toBeInTheDocument()

    await user.type(screen.getByLabelText('Session description'), 'anything')
    await user.keyboard('{Enter}')

    expect(
      await screen.findByText(/Searched the 400 most recent of 812 sessions/)
    ).toBeInTheDocument()
  })

  it('omits the corpus note when every session was searched', async () => {
    const user = userEvent.setup()
    invokeMock.mockResolvedValue({
      matches: [{ session_id: 'session-1', score: 70, reason: 'match' }],
      searched_count: 12,
      total_count: 12,
    })

    renderWithQueryClient(<AiSessionPalette />)

    await user.type(screen.getByLabelText('Session description'), 'anything')
    await user.keyboard('{Enter}')

    await screen.findByText('Auth refactor')
    expect(screen.queryByText(/most recent of/)).not.toBeInTheDocument()
  })

  it('surfaces an inline error when the search fails', async () => {
    const user = userEvent.setup()
    invokeMock.mockRejectedValue('Claude CLI not installed')

    renderWithQueryClient(<AiSessionPalette />)

    await user.type(screen.getByLabelText('Session description'), 'oops')
    await user.keyboard('{Enter}')

    expect(await screen.findByText('Session search failed')).toBeInTheDocument()
    expect(screen.getByText('Claude CLI not installed')).toBeInTheDocument()
  })
})

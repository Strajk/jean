import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AllSessionsResponse, Session } from '@/types/chat'
import { SessionPalette } from './SessionPalette'

const mocks = vi.hoisted(() => ({
  detachSessionListItem: vi.fn(),
  navigateToSession: vi.fn(),
  setSessionPaletteOpen: vi.fn(),
  isNative: true,
}))

let allSessions: AllSessionsResponse

vi.mock('@/lib/session-detach', () => ({
  canDetachSessionToWindow: () => mocks.isNative,
  detachSessionListItem: (...args: unknown[]) =>
    mocks.detachSessionListItem(...args),
}))

vi.mock('@/lib/session-utils', async importOriginal => {
  const actual = (await importOriginal()) as object
  return {
    ...actual,
    navigateToSession: (...args: unknown[]) => mocks.navigateToSession(...args),
  }
})

vi.mock('@/store/ui-store', () => ({
  useUIStore: (selector: (state: unknown) => unknown) =>
    selector({
      sessionPaletteOpen: true,
      setSessionPaletteOpen: mocks.setSessionPaletteOpen,
    }),
}))

vi.mock('@/store/projects-store', () => ({
  useProjectsStore: {
    getState: () => ({ selectedProjectId: 'project-1' }),
  },
}))

vi.mock('@/services/chat', () => ({
  useAllSessions: () => ({ data: allSessions }),
}))

// SessionPalette resolves project icons via useProjects; ProjectAvatar reads
// useAppDataDir. Both are TanStack queries, so mock them to avoid needing a
// QueryClientProvider in these unit tests.
vi.mock('@/services/projects', () => ({
  useProjects: () => ({ data: [] }),
  useAppDataDir: () => ({ data: '/app-data' }),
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

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

describe('SessionPalette', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.isNative = true
    mocks.detachSessionListItem.mockResolvedValue(true)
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
  })

  it('detaches a result without navigating the main window', async () => {
    const user = userEvent.setup()
    render(<SessionPalette />)

    await user.click(
      await screen.findByRole('button', { name: /detach session one/i })
    )

    await waitFor(() => {
      expect(mocks.detachSessionListItem).toHaveBeenCalledWith(
        expect.objectContaining({
          session: expect.objectContaining({ id: 'session-1' }),
          worktreeId: 'worktree-1',
          worktreePath: '/repo',
          projectName: 'Jean',
        })
      )
    })
    expect(mocks.navigateToSession).not.toHaveBeenCalled()
    expect(mocks.setSessionPaletteOpen).toHaveBeenCalledWith(false)
  })

  it('shift-click detaches a result without navigating the main window', async () => {
    render(<SessionPalette />)

    const row = (await screen.findByText('Session one')).closest(
      '[data-slot="command-item"]'
    )
    if (!row) throw new Error('Expected command item row')

    row.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        shiftKey: true,
      })
    )

    await waitFor(() => {
      expect(mocks.detachSessionListItem).toHaveBeenCalledWith(
        expect.objectContaining({
          session: expect.objectContaining({ id: 'session-1' }),
        })
      )
    })
    expect(mocks.navigateToSession).not.toHaveBeenCalled()
  })

  it('hides detached-window affordances outside the native app', () => {
    mocks.isNative = false

    render(<SessionPalette />)

    expect(
      screen.queryByRole('button', { name: /detach session one/i })
    ).not.toBeInTheDocument()
  })
})

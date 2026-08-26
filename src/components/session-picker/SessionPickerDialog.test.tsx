import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AllSessionsResponse, Session } from '@/types/chat'
import { useChatStore } from '@/store/chat-store'
import { useSessionBookmarksStore } from '@/store/session-bookmarks-store'
import type { SessionPickerMode } from '@/store/ui-store'
import { SessionPickerDialog } from './SessionPickerDialog'

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  detachSessionListItem: vi.fn(),
  navigateToSession: vi.fn(),
  setSessionHistoryOpen: vi.fn(),
  setSessionPickerMode: vi.fn(),
  isNative: true,
  mode: 'history' as SessionPickerMode,
}))

let allSessions: AllSessionsResponse

vi.mock('@/lib/transport', () => ({
  invoke: (...args: unknown[]) => mocks.invoke(...args),
}))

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
      sessionHistoryOpen: true,
      setSessionHistoryOpen: mocks.setSessionHistoryOpen,
      sessionPickerMode: mocks.mode,
      setSessionPickerMode: mocks.setSessionPickerMode,
    }),
}))

vi.mock('@/services/chat', () => ({
  useAllSessions: () => ({ data: allSessions }),
}))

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
    last_opened_at: 3_000, // read by default (opened after update)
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

function renderDialog() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const ui: ReactNode = (
    <QueryClientProvider client={queryClient}>
      <SessionPickerDialog />
    </QueryClientProvider>
  )
  return render(ui)
}

describe('SessionPickerDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.isNative = true
    mocks.mode = 'history'
    useSessionBookmarksStore.setState({ bookmarks: {} })
    // Not viewing any session by default so nothing is filtered out.
    useChatStore.setState({ activeWorktreeId: null, activeSessionIds: {} })
    mocks.detachSessionListItem.mockResolvedValue(true)
    mocks.invoke.mockResolvedValue(undefined)
    allSessions = {
      entries: [
        {
          project_id: 'project-1',
          project_name: 'Jean',
          worktree_id: 'worktree-1',
          worktree_name: 'main',
          worktree_path: '/repo',
          sessions: [
            // read completed session (history only)
            session({
              id: 'read-1',
              name: 'Read session',
              last_opened_at: 5_000,
            }),
            // unread completed session (actionable + unread)
            session({
              id: 'unread-1',
              name: 'Unread session',
              updated_at: 4_000,
              last_opened_at: 1_000,
            }),
          ],
        },
      ],
    }
  })

  it('lists all sessions on the History tab', async () => {
    renderDialog()
    expect(await screen.findByText('Read session')).toBeInTheDocument()
    expect(screen.getByText('Unread session')).toBeInTheDocument()
  })

  it('autofocuses the search input on open', async () => {
    renderDialog()
    const input = await screen.findByPlaceholderText(/search all sessions/i)
    await waitFor(() => expect(input).toHaveFocus())
  })

  it('shows the project name on each row', async () => {
    renderDialog()
    await screen.findByText('Read session')
    // Project name renders once per row (two sessions in the same project).
    expect(screen.getAllByText('Jean')).toHaveLength(2)
  })

  it('shows only actionable sessions and Mark all read on the Finished tab', async () => {
    mocks.mode = 'finished'
    renderDialog()

    expect(await screen.findByText('Unread session')).toBeInTheDocument()
    // The read session is not actionable-as-unread but is actionable (completed);
    // it still appears (dimmed), while Mark all read reflects the unread one.
    const markAll = screen.getByText('Mark all read')
    fireEvent.click(markAll)

    await waitFor(() => {
      expect(mocks.invoke).toHaveBeenCalledWith('set_session_last_opened', {
        sessionId: 'unread-1',
      })
    })
  })

  it('renames the History tab to "Recent"', async () => {
    renderDialog()
    await screen.findByText('Read session')
    expect(screen.getByRole('button', { name: 'Recent' })).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'History' })
    ).not.toBeInTheDocument()
  })

  it('hides the currently active session from the Recent tab', async () => {
    // The user is viewing "read-1"; it should not be offered in the picker.
    useChatStore.setState({
      activeWorktreeId: 'worktree-1',
      activeSessionIds: { 'worktree-1': 'read-1' },
    })
    renderDialog()
    expect(await screen.findByText('Unread session')).toBeInTheDocument()
    expect(screen.queryByText('Read session')).not.toBeInTheDocument()
  })

  it('hides the currently active session from the Finished tab', async () => {
    mocks.mode = 'finished'
    useChatStore.setState({
      activeWorktreeId: 'worktree-1',
      activeSessionIds: { 'worktree-1': 'unread-1' },
    })
    renderDialog()
    expect(await screen.findByText('Read session')).toBeInTheDocument()
    expect(screen.queryByText('Unread session')).not.toBeInTheDocument()
  })

  it('switches tabs when a tab is clicked', async () => {
    renderDialog()
    fireEvent.click(await screen.findByRole('button', { name: /finished/i }))
    expect(mocks.setSessionPickerMode).toHaveBeenCalledWith('finished')
  })

  it('lists bookmarked sessions in slot order on the Bookmarks tab', async () => {
    mocks.mode = 'bookmarks'
    useSessionBookmarksStore.setState({
      bookmarks: { 3: 'unread-1', 1: 'read-1' },
    })
    renderDialog()

    expect(
      await screen.findByRole('button', { name: /bookmarks/i })
    ).toBeInTheDocument()
    const rows = screen.getAllByRole('option')
    expect(rows[0]).toHaveTextContent('Read session')
    expect(rows[0]).toHaveTextContent('1')
    expect(rows[1]).toHaveTextContent('Unread session')
    expect(rows[1]).toHaveTextContent('3')
  })

  it('keeps the active session visible on the Bookmarks tab', async () => {
    mocks.mode = 'bookmarks'
    useSessionBookmarksStore.setState({ bookmarks: { 2: 'read-1' } })
    useChatStore.setState({
      activeWorktreeId: 'worktree-1',
      activeSessionIds: { 'worktree-1': 'read-1' },
    })
    renderDialog()

    expect(await screen.findByText('Read session')).toBeInTheDocument()
  })

  it('lists saved sessions with a count badge on the Saved tab', async () => {
    mocks.mode = 'saved'
    const entry = allSessions.entries[0]
    if (!entry) throw new Error('expected a worktree entry')
    entry.sessions.push(
      session({
        id: 'saved-1',
        name: 'Parked session',
        saved_at: 9_000,
      })
    )
    renderDialog()

    expect(await screen.findByText('Parked session')).toBeInTheDocument()
    expect(screen.queryByText('Read session')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /saved/i })).toHaveTextContent(
      '1'
    )
  })

  it('marks saved sessions in mixed lists with a saved-for-later glyph', async () => {
    const entry = allSessions.entries[0]
    if (!entry) throw new Error('expected a worktree entry')
    entry.sessions[0] = session({
      id: 'read-1',
      name: 'Read session',
      saved_at: 9_000,
    })
    renderDialog()

    await screen.findByText('Read session')
    expect(screen.getByLabelText('Saved for later')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /saved/i })).toHaveTextContent(
      '1'
    )
  })

  it('keeps the active session visible on the Saved tab', async () => {
    mocks.mode = 'saved'
    const entry = allSessions.entries[0]
    if (!entry) throw new Error('expected a worktree entry')
    entry.sessions[0] = session({
      id: 'read-1',
      name: 'Read session',
      saved_at: 9_000,
    })
    useChatStore.setState({
      activeWorktreeId: 'worktree-1',
      activeSessionIds: { 'worktree-1': 'read-1' },
    })
    renderDialog()

    expect(await screen.findByText('Read session')).toBeInTheDocument()
  })

  it('explains how to assign when no bookmarks exist', async () => {
    mocks.mode = 'bookmarks'
    renderDialog()
    expect(
      await screen.findByText(
        /press option\+1–9 on a session to assign a slot/i
      )
    ).toBeInTheDocument()
  })

  it('detaches a row via its detach button without navigating', async () => {
    renderDialog()
    const btn = await screen.findByRole('button', {
      name: /detach read session/i,
    })
    fireEvent.click(btn)

    await waitFor(() => {
      expect(mocks.detachSessionListItem).toHaveBeenCalledWith(
        expect.objectContaining({
          session: expect.objectContaining({ id: 'read-1' }),
        })
      )
    })
    expect(mocks.navigateToSession).not.toHaveBeenCalled()
  })

  it('Shift+Enter detaches the highlighted row instead of opening it', async () => {
    const user = userEvent.setup()
    renderDialog()
    await screen.findByText('Read session')

    // First row is highlighted by default; Shift+Enter on the input detaches it.
    const input = screen.getByPlaceholderText(/search all sessions/i)
    input.focus()
    await user.keyboard('{Shift>}{Enter}{/Shift}')

    await waitFor(() => {
      expect(mocks.detachSessionListItem).toHaveBeenCalled()
    })
    expect(mocks.navigateToSession).not.toHaveBeenCalled()
  })
})

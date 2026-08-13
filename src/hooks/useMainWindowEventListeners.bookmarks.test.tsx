import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { useChatStore } from '@/store/chat-store'
import { useProjectsStore } from '@/store/projects-store'
import { useSessionBookmarksStore } from '@/store/session-bookmarks-store'
import { useUIStore } from '@/store/ui-store'
import type { AllSessionsResponse, Session } from '@/types/chat'
import { useMainWindowEventListeners } from './useMainWindowEventListeners'

const { mockInvoke, mockListen } = vi.hoisted(() => ({
  mockInvoke: vi.fn().mockResolvedValue(undefined),
  mockListen: vi.fn().mockResolvedValue(() => {
    /* noop cleanup */
  }),
}))

vi.mock('@/lib/transport', () => ({
  invoke: mockInvoke,
  listen: mockListen,
  listenLocal: mockListen,
}))

vi.mock('@/lib/environment', async importOriginal => ({
  ...((await importOriginal()) as object),
  isNativeApp: () => true,
  hasBackend: () => true,
}))

vi.mock('@/lib/platform', async importOriginal => {
  const actual = await importOriginal()
  return {
    ...(actual as object),
    get isClientMacOS() {
      return true
    },
  }
})

vi.mock('./use-command-context', () => ({
  useCommandContext: () => ({
    openPreferences: vi.fn(),
    showToast: vi.fn(),
  }),
}))

vi.mock('@/services/preferences', async importOriginal => {
  const actual = await importOriginal()
  return {
    ...(actual as object),
    usePreferences: () => ({ data: undefined }),
  }
})

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
  },
}))

let queryClient: QueryClient

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
}

function dispatchDigit(
  digit: number,
  modifiers: { ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean }
) {
  document.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: modifiers.altKey ? '¡' : String(digit),
      code: `Digit${digit}`,
      bubbles: true,
      cancelable: true,
      ...modifiers,
    })
  )
}

describe('session bookmark keydown wiring', () => {
  beforeEach(() => {
    mockInvoke.mockClear()
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })
    queryClient.setQueryData<AllSessionsResponse>(['all-sessions'], {
      entries: [
        {
          project_id: 'project-1',
          project_name: 'Project',
          worktree_id: 'worktree-1',
          worktree_name: 'main',
          worktree_path: '/tmp/wt',
          sessions: [
            {
              id: 'session-1',
              name: 'Bookmarked session',
              order: 0,
              created_at: 1,
              updated_at: 2,
              messages: [],
            } as Session,
          ],
        },
      ],
    })
    useSessionBookmarksStore.setState({ bookmarks: {} })
    useChatStore.setState({
      activeWorktreeId: 'worktree-1',
      activeSessionIds: { 'worktree-1': 'session-1' },
    })
    useProjectsStore.setState({
      selectedProjectId: 'project-1',
      selectedWorktreeId: 'worktree-1',
    })
    useUIStore.setState({
      sessionChatModalOpen: false,
      sessionChatModalWorktreeId: null,
    })
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('assigns with Option+digit from the capture-phase listener', () => {
    const { unmount } = renderHook(() => useMainWindowEventListeners(), {
      wrapper,
    })

    dispatchDigit(5, { altKey: true })

    expect(useSessionBookmarksStore.getState().getBookmark(5)).toBe('session-1')
    unmount()
  })

  it('recalls with Ctrl+digit even though eventToShortcutString is null on macOS native', () => {
    useSessionBookmarksStore.getState().assignBookmark(8, 'session-1')
    useChatStore.setState({
      activeWorktreeId: null,
      activeSessionIds: {},
    })

    const { unmount } = renderHook(() => useMainWindowEventListeners(), {
      wrapper,
    })

    dispatchDigit(8, { ctrlKey: true })

    expect(useChatStore.getState().activeSessionIds['worktree-1']).toBe(
      'session-1'
    )
    unmount()
  })

  it('does not steal Cmd+digit for bookmarks', () => {
    const { unmount } = renderHook(() => useMainWindowEventListeners(), {
      wrapper,
    })

    dispatchDigit(1, { metaKey: true })

    expect(useSessionBookmarksStore.getState().bookmarks).toEqual({})
    unmount()
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUIStore } from '@/store/ui-store'
import type { ScratchpadListItem } from '@/services/scratchpads'
import type { AllSessionsResponse, Session } from '@/types/chat'
import { ScratchpadBrowserDialog } from './ScratchpadBrowserDialog'

const openScratchpadFromBrowser = vi.hoisted(() => vi.fn())

vi.mock('./scratchpad-browser-utils', async importOriginal => {
  const actual = (await importOriginal()) as object
  return {
    ...actual,
    openScratchpadFromBrowser: (...args: unknown[]) =>
      openScratchpadFromBrowser(...args),
  }
})

let pads: ScratchpadListItem[]
let allSessions: AllSessionsResponse

vi.mock('@/services/scratchpads', async importOriginal => {
  const actual = (await importOriginal()) as object
  return {
    ...actual,
    useScratchpadList: () => ({ data: pads, isFetching: false }),
    useScratchpadContent: () => ({
      data: 'full markdown body',
      isFetching: false,
    }),
  }
})

vi.mock('@/services/chat', () => ({
  useAllSessions: () => ({ data: allSessions }),
}))

vi.mock('@/services/projects', () => ({
  useProjects: () => ({
    data: [
      {
        id: 'proj-1',
        name: 'Jean',
        path: '/repo',
        default_branch: 'main',
        added_at: 1,
        order: 0,
      },
    ],
  }),
  useAppDataDir: () => ({ data: '/app-data' }),
}))

function session(overrides: Partial<Session>): Session {
  return {
    id: 'sess-1',
    worktree_id: 'wt-1',
    name: 'Fix auth',
    created_at: 1,
    updated_at: 2,
    messages: [],
    archived_at: null,
    backend: 'claude',
    ...overrides,
  } as Session
}

function renderDialog() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const ui: ReactNode = (
    <QueryClientProvider client={queryClient}>
      <ScratchpadBrowserDialog />
    </QueryClientProvider>
  )
  return render(ui)
}

describe('ScratchpadBrowserDialog', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })

  beforeEach(() => {
    openScratchpadFromBrowser.mockClear()
    useUIStore.setState({ scratchpadBrowserOpen: true })
    pads = [
      {
        scope: 'session',
        scopeId: 'sess-1',
        preview: 'ask about tokens',
        modifiedAt: Date.now(),
      },
      {
        scope: 'project',
        scopeId: 'proj-1',
        preview: 'project roadmap',
        modifiedAt: Date.now() - 60_000,
      },
    ]
    allSessions = {
      entries: [
        {
          project_id: 'proj-1',
          project_name: 'Jean',
          worktree_id: 'wt-1',
          worktree_name: 'main',
          worktree_path: '/repo',
          sessions: [session({ id: 'sess-1', name: 'Fix auth' })],
        },
      ],
    }
  })

  it('lists session and project pads with previews', () => {
    renderDialog()
    expect(screen.getAllByText('Fix auth').length).toBeGreaterThan(0)
    expect(screen.getByText('ask about tokens')).toBeInTheDocument()
    expect(screen.getAllByText('Jean').length).toBeGreaterThan(0)
    expect(screen.getByText('project roadmap')).toBeInTheDocument()
    expect(screen.getByText('full markdown body')).toBeInTheDocument()
  })

  it('opens the highlighted pad from the Open button', () => {
    renderDialog()
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
    expect(openScratchpadFromBrowser).toHaveBeenCalledTimes(1)
    expect(openScratchpadFromBrowser.mock.calls[0]?.[0]).toMatchObject({
      scope: 'session',
      scopeId: 'sess-1',
      title: 'Fix auth',
    })
  })

  it('shows an empty state when there are no pads', () => {
    pads = []
    allSessions = { entries: [] }
    renderDialog()
    expect(
      screen.getByText(/No scratchpads yet/i)
    ).toBeInTheDocument()
  })
})

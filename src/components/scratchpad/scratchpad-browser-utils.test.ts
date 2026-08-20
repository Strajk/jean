import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session } from '@/types/chat'
import type { Project } from '@/types/projects'
import type { SessionListItem } from '@/lib/session-utils'
import type { ScratchpadListItem } from '@/services/scratchpads'
import { useProjectsStore } from '@/store/projects-store'
import { useUIStore } from '@/store/ui-store'
import {
  buildScratchpadRows,
  openScratchpadFromBrowser,
  parseScratchpadRowKey,
  partitionScratchpadRows,
  scratchpadRowKey,
} from './scratchpad-browser-utils'

const navigateToSession = vi.hoisted(() => vi.fn())

vi.mock('@/lib/session-utils', async importOriginal => {
  const actual = (await importOriginal()) as object
  return {
    ...actual,
    navigateToSession: (...args: unknown[]) => navigateToSession(...args),
  }
})

function pad(
  overrides: Partial<ScratchpadListItem> &
    Pick<ScratchpadListItem, 'scope' | 'scopeId'>
): ScratchpadListItem {
  return {
    preview: 'note preview',
    modifiedAt: 1_000,
    ...overrides,
  }
}

function sessionItem(id: string, name: string): SessionListItem {
  return {
    session: { id, name } as Session,
    projectId: 'proj-1',
    projectName: 'Jean',
    worktreeId: 'wt-1',
    worktreeName: 'main',
    worktreePath: '/repo',
  }
}

const project: Project = {
  id: 'proj-1',
  name: 'Jean',
  path: '/repo',
  default_branch: 'main',
  added_at: 1,
  order: 0,
}

describe('scratchpad browser utils', () => {
  beforeEach(() => {
    navigateToSession.mockClear()
    useUIStore.setState({
      scratchpadBrowserOpen: true,
      scratchpadOpen: null,
      scratchpadTargetId: null,
      scratchpadTargetTitle: null,
    })
    useProjectsStore.setState({ selectedProjectId: null })
  })

  it('parses and builds row keys', () => {
    expect(scratchpadRowKey('session', 'abc')).toBe('session:abc')
    expect(parseScratchpadRowKey('session:abc')).toEqual({
      scope: 'session',
      scopeId: 'abc',
    })
    expect(parseScratchpadRowKey('project:proj-1')).toEqual({
      scope: 'project',
      scopeId: 'proj-1',
    })
    expect(parseScratchpadRowKey('nope')).toBeNull()
  })

  it('joins pads to session and project names and marks orphans', () => {
    const sessions = new Map([['sess-1', sessionItem('sess-1', 'Fix auth')]])
    const projects = new Map([['proj-1', project]])
    const rows = buildScratchpadRows(
      [
        pad({
          scope: 'session',
          scopeId: 'sess-1',
          preview: 'ask about tokens',
        }),
        pad({ scope: 'session', scopeId: 'gone-session' }),
        pad({ scope: 'project', scopeId: 'proj-1', preview: 'roadmap' }),
        pad({ scope: 'project', scopeId: 'gone-project' }),
      ],
      sessions,
      projects
    )

    expect(rows[0]).toMatchObject({
      title: 'Fix auth',
      subtitle: 'Jean · main',
      orphaned: false,
    })
    expect(rows[1]).toMatchObject({
      title: 'Deleted session (gone-ses)',
      orphaned: true,
    })
    expect(rows[2]).toMatchObject({
      title: 'Jean',
      subtitle: 'Project',
      orphaned: false,
    })
    expect(rows[3]).toMatchObject({
      title: 'Deleted project (gone-pro)',
      orphaned: true,
    })
  })

  it('partitions project pads from session pads', () => {
    const rows = buildScratchpadRows(
      [
        pad({ scope: 'session', scopeId: 's1' }),
        pad({ scope: 'project', scopeId: 'p1' }),
      ],
      new Map(),
      new Map()
    )
    expect(partitionScratchpadRows(rows).sessions).toHaveLength(1)
    expect(partitionScratchpadRows(rows).projects).toHaveLength(1)
  })

  it('opens a session pad by navigating and pinning the docked editor', () => {
    const row = buildScratchpadRows(
      [pad({ scope: 'session', scopeId: 'sess-1', preview: 'draft' })],
      new Map([['sess-1', sessionItem('sess-1', 'Fix auth')]]),
      new Map([['proj-1', project]])
    )[0]
    if (!row) throw new Error('expected a session row')

    openScratchpadFromBrowser(row)

    expect(useUIStore.getState().scratchpadBrowserOpen).toBe(false)
    expect(navigateToSession).toHaveBeenCalledWith(row.sessionItem)
    expect(useUIStore.getState().scratchpadOpen).toBe('session')
    expect(useUIStore.getState().scratchpadTargetId).toBe('sess-1')
    expect(useUIStore.getState().scratchpadTargetTitle).toBe('Fix auth')
  })

  it('opens a project pad without navigating to a session', () => {
    const selectProject = vi.spyOn(useProjectsStore.getState(), 'selectProject')
    const row = buildScratchpadRows(
      [pad({ scope: 'project', scopeId: 'proj-1' })],
      new Map(),
      new Map([['proj-1', project]])
    )[0]
    if (!row) throw new Error('expected a project row')

    openScratchpadFromBrowser(row)

    expect(navigateToSession).not.toHaveBeenCalled()
    expect(selectProject).toHaveBeenCalledWith('proj-1')
    expect(useUIStore.getState().scratchpadOpen).toBe('project')
    expect(useUIStore.getState().scratchpadTargetId).toBe('proj-1')
  })

  it('does not navigate when the owning session is gone', () => {
    const row = buildScratchpadRows(
      [pad({ scope: 'session', scopeId: 'gone-session' })],
      new Map(),
      new Map()
    )[0]
    if (!row) throw new Error('expected an orphaned session row')

    openScratchpadFromBrowser(row)

    expect(navigateToSession).not.toHaveBeenCalled()
    expect(useUIStore.getState().scratchpadOpen).toBe('session')
    expect(useUIStore.getState().scratchpadTargetId).toBe('gone-session')
  })
})

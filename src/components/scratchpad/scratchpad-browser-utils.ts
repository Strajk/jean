// [STRAJK FORK] Join on-disk scratchpads to session/project names so the
// global browser can list every pad without opening each one.

import { navigateToSession, type SessionListItem } from '@/lib/session-utils'
import { useProjectsStore } from '@/store/projects-store'
import { useUIStore } from '@/store/ui-store'
import type { Project } from '@/types/projects'
import type { ScratchpadListItem, ScratchpadScope } from '@/services/scratchpads'

export interface ScratchpadBrowserRow extends ScratchpadListItem {
  title: string
  subtitle: string
  sessionItem: SessionListItem | null
  project: Project | null
  orphaned: boolean
}

export function scratchpadRowKey(
  scope: ScratchpadScope,
  scopeId: string
): string {
  return `${scope}:${scopeId}`
}

export function parseScratchpadRowKey(
  value: string
): { scope: ScratchpadScope; scopeId: string } | null {
  const idx = value.indexOf(':')
  if (idx <= 0) return null
  const scope = value.slice(0, idx)
  const scopeId = value.slice(idx + 1)
  if ((scope !== 'session' && scope !== 'project') || !scopeId) return null
  return { scope, scopeId }
}

function shortId(id: string): string {
  return id.length > 8 ? id.slice(0, 8) : id
}

export function buildScratchpadRows(
  pads: ScratchpadListItem[],
  sessions: Map<string, SessionListItem>,
  projects: Map<string, Project>
): ScratchpadBrowserRow[] {
  return pads.map(pad => {
    if (pad.scope === 'project') {
      const project = projects.get(pad.scopeId) ?? null
      return {
        ...pad,
        title: project?.name ?? `Deleted project (${shortId(pad.scopeId)})`,
        subtitle: 'Project',
        sessionItem: null,
        project,
        orphaned: !project,
      }
    }

    const sessionItem = sessions.get(pad.scopeId) ?? null
    return {
      ...pad,
      title:
        sessionItem?.session.name ??
        `Deleted session (${shortId(pad.scopeId)})`,
      subtitle: sessionItem
        ? [sessionItem.projectName, sessionItem.worktreeName]
            .filter(Boolean)
            .join(' · ')
        : 'Session',
      sessionItem,
      project: sessionItem
        ? (projects.get(sessionItem.projectId) ?? null)
        : null,
      orphaned: !sessionItem,
    }
  })
}

export function partitionScratchpadRows(rows: ScratchpadBrowserRow[]): {
  projects: ScratchpadBrowserRow[]
  sessions: ScratchpadBrowserRow[]
} {
  return {
    projects: rows.filter(row => row.scope === 'project'),
    sessions: rows.filter(row => row.scope === 'session'),
  }
}

/**
 * Close the browser, jump to the owning session/project when it still exists,
 * and open the docked editor on that exact pad (not "whatever is current").
 */
export function openScratchpadFromBrowser(row: ScratchpadBrowserRow): void {
  const ui = useUIStore.getState()
  ui.setScratchpadBrowserOpen(false)
  if (row.scope === 'session' && row.sessionItem) {
    navigateToSession(row.sessionItem)
  } else if (row.scope === 'project' && !row.orphaned) {
    useProjectsStore.getState().selectProject(row.scopeId)
  }
  ui.setScratchpadOpen(row.scope, { id: row.scopeId, title: row.title })
}

import { useEffect, useState, useCallback, useMemo } from 'react'
import { defaultFilter } from 'cmdk'
import { useUIStore } from '@/store/ui-store'
// Kept after the session-utils refactor: SessionPalette's bare-`>` filter
// reads `selectedProjectId` directly to scope results to the active project.
import { useProjectsStore } from '@/store/projects-store'
import { useAllSessions } from '@/services/chat'
import { useProjects } from '@/services/projects'
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandItem,
} from '@/components/ui/command'
import { type SessionListItem, navigateToSession } from '@/lib/session-utils'
import {
  canDetachSessionToWindow,
  detachSessionListItem,
} from '@/lib/session-detach'
// Shared with the unified session picker so every session surface renders the
// same row + match highlighting.
import { SessionRow } from '@/components/session-picker/session-row'
import type { Project } from '@/types/projects'

export function SessionPalette() {
  const sessionPaletteOpen = useUIStore(state => state.sessionPaletteOpen)
  const setSessionPaletteOpen = useUIStore(state => state.setSessionPaletteOpen)
  const [search, setSearch] = useState('')

  // Lazy-load sessions only when palette is open
  const { data: allSessions } = useAllSessions(sessionPaletteOpen)
  const { data: projects = [] } = useProjects()

  const projectMap = useMemo(() => {
    const map = new Map<string, Project>()
    for (const p of projects) map.set(p.id, p)
    return map
  }, [projects])

  // Flatten, filter archived, sort by updated_at desc
  const flatSessions = useMemo((): SessionListItem[] => {
    if (!allSessions?.entries) return []

    const result: SessionListItem[] = []
    for (const entry of allSessions.entries) {
      for (const session of entry.sessions) {
        if (session.archived_at) continue
        result.push({
          session,
          projectId: entry.project_id,
          projectName: entry.project_name,
          worktreeId: entry.worktree_id,
          worktreeName: entry.worktree_name,
          worktreePath: entry.worktree_path,
        })
      }
    }

    result.sort((a, b) => b.session.updated_at - a.session.updated_at)
    return result
  }, [allSessions])

  const closePalette = useCallback(() => {
    setSessionPaletteOpen(false)
    setSearch('')
  }, [setSessionPaletteOpen])

  const handleSelect = useCallback(
    (item: SessionListItem) => {
      closePalette()
      navigateToSession(item)
    },
    [closePalette]
  )

  const handleDetach = useCallback(
    async (item: SessionListItem) => {
      const detached = await detachSessionListItem(item)
      if (detached) closePalette()
    },
    [closePalette]
  )

  const detachAvailable = canDetachSessionToWindow()

  const handleOpenChange = useCallback(
    (open: boolean) => {
      setSessionPaletteOpen(open)
      if (!open) setSearch('')
    },
    [setSessionPaletteOpen]
  )

  // Effective per-field queries for highlighting. With `>`, the left half
  // applies to the project name and the right half to session/worktree text.
  // Without `>`, the same query is tried against both fields — whichever
  // happens to match gets highlighted (the other field is left untouched).
  const { projectQuery, sessionQuery } = useMemo(() => {
    const delim = search.indexOf('>')
    if (delim < 0) return { projectQuery: search, sessionQuery: search }
    return {
      projectQuery: search.slice(0, delim).trim(),
      sessionQuery: search.slice(delim + 1).trim(),
    }
  }, [search])

  // `>` splits the query into a project filter (left) and a session filter
  // (right). Each side is fuzzy-matched independently using cmdk's default
  // scorer, against `keywords[0]` (project name) and `keywords[1]` (session +
  // worktree) respectively. Without `>`, fall back to cmdk's default behavior
  // so single-token searches keep working as before.
  //
  // Special case: a bare `>` (empty left half) scopes the search to the
  // currently selected project — `keywords[2]` carries the project id and we
  // gate on exact-id match. If nothing is selected, the project gate is
  // dropped and behavior reduces to "search session/worktree across all
  // projects" so the palette never silently goes empty.
  const filter = useCallback(
    (value: string, search: string, keywords?: string[]): number => {
      const delim = search.indexOf('>')
      if (delim < 0) return defaultFilter(value, search, keywords)

      const projQuery = search.slice(0, delim).trim()
      const sessQuery = search.slice(delim + 1).trim()
      const projText = keywords?.[0] ?? ''
      const sessText = keywords?.[1] ?? ''
      const itemProjectId = keywords?.[2] ?? ''

      let projScore: number
      if (projQuery) {
        projScore = defaultFilter(projText, projQuery)
      } else {
        const activeProjectId = useProjectsStore.getState().selectedProjectId
        projScore = activeProjectId && itemProjectId !== activeProjectId ? 0 : 1
      }
      const sessScore = sessQuery ? defaultFilter(sessText, sessQuery) : 1
      return projScore && sessScore ? projScore * sessScore : 0
    },
    []
  )

  // Cmd+P keybinding (with !shiftKey guard to avoid conflict with Cmd+Shift+P)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'p' && (e.metaKey || e.ctrlKey) && !e.shiftKey) {
        e.preventDefault()
        setSessionPaletteOpen(!sessionPaletteOpen)
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [sessionPaletteOpen, setSessionPaletteOpen])

  return (
    <CommandDialog
      open={sessionPaletteOpen}
      onOpenChange={handleOpenChange}
      title="Go to Session"
      description="Search sessions across all projects"
      className="top-4 translate-y-0 sm:top-[50%] sm:translate-y-[-50%] sm:max-w-3xl"
      disablePointerSelection
      filter={filter}
    >
      <CommandInput
        placeholder="Search sessions..."
        value={search}
        onValueChange={setSearch}
      />
      <CommandList className="max-h-[min(70vh,800px)]">
        <CommandEmpty>No sessions found.</CommandEmpty>

        {/* Flat, table-aligned list mirroring the unified SessionPickerDialog so
            every session surface looks the same. Each row carries its own
            project column (instead of a CommandGroup heading), which also keeps
            the recency-sorted order intact across projects. */}
        {flatSessions.map(item => (
          <CommandItem
            key={`${item.worktreeId}-${item.session.id}`}
            value={`${item.session.name} ${item.worktreeName} ${item.projectName} ${item.session.id}`}
            keywords={[
              item.projectName,
              `${item.session.name} ${item.worktreeName}`,
              item.projectId,
            ]}
            className="group/row"
            onSelect={() => handleSelect(item)}
            onClickCapture={event => {
              if (!detachAvailable || !event.shiftKey) return
              event.preventDefault()
              event.stopPropagation()
              void handleDetach(item)
            }}
          >
            <SessionRow
              item={item}
              project={projectMap.get(item.projectId)}
              // `>` splits the query: left half highlights the project column,
              // right half highlights the session/worktree text.
              highlightQuery={sessionQuery}
              projectHighlightQuery={projectQuery}
              detachAvailable={detachAvailable}
              onDetach={() => void handleDetach(item)}
            />
          </CommandItem>
        ))}
      </CommandList>
    </CommandDialog>
  )
}

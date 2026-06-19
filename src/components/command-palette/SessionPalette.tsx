import { useEffect, useState, useCallback, useMemo, type ReactNode } from 'react'
import { defaultFilter } from 'cmdk'
import { PanelTopOpen } from 'lucide-react'
import { useUIStore } from '@/store/ui-store'
// Kept after the session-utils refactor: SessionPalette's bare-`>` filter
// reads `selectedProjectId` directly to scope results to the active project.
import { useProjectsStore } from '@/store/projects-store'
import { useAllSessions } from '@/services/chat'
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from '@/components/ui/command'
import {
  type SessionListItem,
  formatRelativeTime,
  navigateToSession,
} from '@/lib/session-utils'
import {
  canDetachSessionToWindow,
  detachSessionListItem,
} from '@/lib/session-detach'

// Greedy left-to-right subsequence match. Returns indices in `text` where each
// query character lands, or null if the query isn't a subsequence of the text.
// This is independent of cmdk's scorer (which doesn't expose positions) and
// just exists so we can paint the matched glyphs in the result rows.
function fuzzyMatchPositions(text: string, query: string): number[] | null {
  if (!query) return null
  const t = text.toLowerCase()
  const q = query.toLowerCase()
  const positions: number[] = []
  let qi = 0
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) {
      positions.push(i)
      qi++
    }
  }
  return qi === q.length ? positions : null
}

function Highlight({
  text,
  query,
}: {
  text: string
  query: string
}): ReactNode {
  const trimmed = query.trim()
  if (!trimmed) return text
  const positions = fuzzyMatchPositions(text, trimmed)
  if (!positions || positions.length === 0) return text

  const set = new Set(positions)
  const out: ReactNode[] = []
  let buffer = ''
  let bufferIsMatch = false
  for (let i = 0; i < text.length; i++) {
    const isMatch = set.has(i)
    if (i === 0) {
      buffer = text.charAt(i)
      bufferIsMatch = isMatch
      continue
    }
    if (isMatch === bufferIsMatch) {
      buffer += text.charAt(i)
    } else {
      out.push(
        bufferIsMatch ? (
          <mark
            key={out.length}
            className="rounded-[2px] bg-yellow-400/40 text-inherit dark:bg-yellow-400/30"
          >
            {buffer}
          </mark>
        ) : (
          <span key={out.length}>{buffer}</span>
        )
      )
      buffer = text.charAt(i)
      bufferIsMatch = isMatch
    }
  }
  if (buffer) {
    out.push(
      bufferIsMatch ? (
        <mark
          key={out.length}
          className="rounded-[2px] bg-yellow-400/40 text-inherit dark:bg-yellow-400/30"
        >
          {buffer}
        </mark>
      ) : (
        <span key={out.length}>{buffer}</span>
      )
    )
  }
  return <>{out}</>
}

export function SessionPalette() {
  const sessionPaletteOpen = useUIStore(state => state.sessionPaletteOpen)
  const setSessionPaletteOpen = useUIStore(
    state => state.setSessionPaletteOpen
  )
  const [search, setSearch] = useState('')

  // Lazy-load sessions only when palette is open
  const { data: allSessions } = useAllSessions(sessionPaletteOpen)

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

  // Group by project for display
  const groupedSessions = useMemo(() => {
    const groups = new Map<string, SessionListItem[]>()
    for (const item of flatSessions) {
      const existing = groups.get(item.projectName)
      if (existing) {
        existing.push(item)
      } else {
        groups.set(item.projectName, [item])
      }
    }
    return groups
  }, [flatSessions])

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
        const activeProjectId =
          useProjectsStore.getState().selectedProjectId
        projScore =
          activeProjectId && itemProjectId !== activeProjectId ? 0 : 1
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
      className="top-4 translate-y-0 sm:top-[50%] sm:translate-y-[-50%] sm:max-w-2xl"
      disablePointerSelection
      filter={filter}
    >
      <CommandInput
        placeholder="Search sessions..."
        value={search}
        onValueChange={setSearch}
      />
      <CommandList className="max-h-[800px]">
        <CommandEmpty>No sessions found.</CommandEmpty>

        {Array.from(groupedSessions.entries()).map(
          ([projectName, sessions]) => (
            <CommandGroup
              key={projectName}
              heading={<Highlight text={projectName} query={projectQuery} />}
            >
              {sessions.map(item => (
                <CommandItem
                  key={`${item.worktreeId}-${item.session.id}`}
                  value={`${item.session.name} ${item.worktreeName} ${item.projectName}`}
                  keywords={[
                    item.projectName,
                    `${item.session.name} ${item.worktreeName}`,
                    item.projectId,
                  ]}
                  onSelect={() => handleSelect(item)}
                  onClickCapture={event => {
                    if (!detachAvailable || !event.shiftKey) return
                    event.preventDefault()
                    event.stopPropagation()
                    void handleDetach(item)
                  }}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <span className="truncate">
                      <Highlight
                        text={item.session.name}
                        query={sessionQuery}
                      />
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      <Highlight
                        text={item.worktreeName}
                        query={sessionQuery}
                      />
                    </span>
                  </div>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                    {formatRelativeTime(item.session.updated_at)}
                  </span>
                  {detachAvailable && (
                    <button
                      type="button"
                      aria-label={`Detach ${item.session.name}`}
                      title="Detach session without opening it in the main window"
                      className="-mr-1 ml-1 rounded-sm p-1 text-muted-foreground opacity-70 transition-colors hover:bg-accent hover:text-foreground hover:opacity-100"
                      onMouseDown={event => {
                        event.preventDefault()
                        event.stopPropagation()
                      }}
                      onClick={event => {
                        event.preventDefault()
                        event.stopPropagation()
                        void handleDetach(item)
                      }}
                    >
                      <PanelTopOpen className="h-3.5 w-3.5" />
                    </button>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          )
        )}
      </CommandList>
    </CommandDialog>
  )
}

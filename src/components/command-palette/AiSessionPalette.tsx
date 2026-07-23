// [strajk-fork] AI Session Search palette (mod+alt+p).
//
// A sibling to the fuzzy command palette (mod+k): instead of matching on a
// session's (often auto-generated, slightly-off) title, you type what a session
// was *about* and a fast one-shot model ranks all sessions by confidence, best
// guesses first with a short reason. Complements — does not replace — mod+k.
//
// Built from the low-level Dialog + Command primitives (not CommandDialog) so we
// can set shouldFilter={false}: cmdk's default fuzzy filter would hide highly
// ranked results whose *name* doesn't contain the typed query — which is exactly
// the case this feature exists to solve. See the local spec at
// .strajk/customizations/xx-ai-session-search.md.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, MessageSquare, AlertTriangle } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { invoke } from '@/lib/transport'
import { useAllSessions } from '@/services/chat'
import { useUIStore } from '@/store/ui-store'
import { useChatStore } from '@/store/chat-store'
import { useProjectsStore } from '@/store/projects-store'
import { cn } from '@/lib/utils'
import type { Session, SessionMatchResponse } from '@/types/chat'

interface SessionLocation {
  session: Session
  projectId: string
  projectName: string
  worktreeId: string
  worktreeName: string
  worktreePath: string
}

export function AiSessionPalette() {
  const open = useUIStore(state => state.aiSessionPaletteOpen)
  const setOpen = useUIStore(state => state.setAiSessionPaletteOpen)
  const queryClient = useQueryClient()

  const [query, setQuery] = useState('')
  const [submittedQuery, setSubmittedQuery] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [matches, setMatches] = useState<SessionMatchResponse['matches']>([])
  const [hasSearched, setHasSearched] = useState(false)
  const [highlighted, setHighlighted] = useState<string>('')
  // Corpus stats from the last search, so the footer can disclose how much of
  // the corpus was actually ranked (the backend caps the candidate list).
  const [corpus, setCorpus] = useState<{
    searched: number
    total: number
  } | null>(null)

  // Only fetch the session corpus while the palette is open.
  const { data: allSessions } = useAllSessions(open)

  // Refresh the corpus each time the palette opens so freshly-created sessions
  // are searchable, and reset transient search state.
  useEffect(() => {
    if (open) {
      queryClient.invalidateQueries({ queryKey: ['all-sessions'] })
    } else {
      setQuery('')
      setSubmittedQuery('')
      setIsLoading(false)
      setError(null)
      setMatches([])
      setHasSearched(false)
      setHighlighted('')
      setCorpus(null)
    }
  }, [open, queryClient])

  // sessionId -> full location, for mapping AI results back to navigable sessions.
  const sessionsById = useMemo(() => {
    const map = new Map<string, SessionLocation>()
    for (const entry of allSessions?.entries ?? []) {
      for (const session of entry.sessions) {
        if (session.archived_at) continue
        map.set(session.id, {
          session,
          projectId: entry.project_id,
          projectName: entry.project_name,
          worktreeId: entry.worktree_id,
          worktreeName: entry.worktree_name,
          worktreePath: entry.worktree_path,
        })
      }
    }
    return map
  }, [allSessions])

  // Resolve AI matches to real sessions, dropping any hallucinated ids, and
  // keep the model's best-first ordering.
  const results = useMemo(() => {
    return matches
      .map(match => {
        const location = sessionsById.get(match.session_id)
        return location ? { match, location } : null
      })
      .filter(
        (
          r
        ): r is {
          match: SessionMatchResponse['matches'][number]
          location: SessionLocation
        } => r !== null
      )
  }, [matches, sessionsById])

  const runSearch = useCallback(async () => {
    const description = query.trim()
    if (!description || isLoading) return

    setIsLoading(true)
    setError(null)
    setHasSearched(true)
    setSubmittedQuery(description)

    try {
      const response = await invoke<SessionMatchResponse>(
        'search_sessions_ai',
        { description }
      )
      setMatches(response.matches ?? [])
      setHighlighted(response.matches?.[0]?.session_id ?? '')
      setCorpus(
        typeof response.searched_count === 'number' &&
          typeof response.total_count === 'number'
          ? { searched: response.searched_count, total: response.total_count }
          : null
      )
    } catch (err) {
      setMatches([])
      setCorpus(null)
      setError(typeof err === 'string' ? err : String(err))
    } finally {
      setIsLoading(false)
    }
  }, [query, isLoading])

  const handleSelect = useCallback(
    (location: SessionLocation) => {
      const { selectedProjectId, selectProject } = useProjectsStore.getState()
      const { setActiveSession, clearActiveWorktree, setLastOpenedForProject } =
        useChatStore.getState()

      if (selectedProjectId !== location.projectId) {
        selectProject(location.projectId)
      }

      // Land on the project canvas, then queue the session's auto-open so it
      // survives the lazy-mount + Suspense remount (same path UnreadBell uses).
      clearActiveWorktree()
      setActiveSession(location.worktreeId, location.session.id)
      setLastOpenedForProject(
        location.projectId,
        location.worktreeId,
        location.session.id
      )
      useUIStore
        .getState()
        .markWorktreeForAutoOpenSession(
          location.worktreeId,
          location.session.id
        )

      setOpen(false)
    },
    [setOpen]
  )

  const dirty = query.trim() !== submittedQuery

  // Explicit submit (Enter) is deliberate, not a missing feature: unlike mod+k's
  // local fuzzy filter, every search here is a billed one-shot model call taking
  // seconds. Search-as-you-type would fire a call per keystroke, and half-typed
  // descriptions rank badly anyway — the model needs the *whole* thought
  // ("the session where I fixed the worktree race"), not a prefix of it. So the
  // query is committed once, on purpose. Do not "fix" this with a debounce.
  const handleInputKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key !== 'Enter') return
      // While the query differs from the last search (or nothing searched yet),
      // Enter runs the AI search. Once results reflect the current query, let
      // cmdk's own Enter select the highlighted result.
      if (dirty || results.length === 0) {
        e.preventDefault()
        e.stopPropagation()
        void runSearch()
      }
    },
    [dirty, results.length, runSearch]
  )

  const inputRef = useRef<HTMLInputElement>(null)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        className="top-4 translate-y-0 overflow-hidden p-0 sm:top-[50%] sm:max-w-2xl sm:translate-y-[-50%] [&>[data-slot=dialog-close]]:top-2.5"
        showCloseButton
        onOpenAutoFocus={e => {
          e.preventDefault()
          inputRef.current?.focus()
        }}
      >
        {/* sr-only title/description for a11y (Radix Dialog requires a title) */}
        <DialogTitle className="sr-only">AI session search</DialogTitle>
        <DialogDescription className="sr-only">
          Find a session by describing what it was about.
        </DialogDescription>
        <Command
          shouldFilter={false}
          value={highlighted}
          onValueChange={setHighlighted}
          className="[&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group]]:px-2 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-2"
        >
          <div className="flex h-12 items-center gap-2 border-b px-3">
            <input
              ref={inputRef}
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder="Describe a session — press Enter to search…"
              className="placeholder:text-muted-foreground flex h-10 w-full rounded-md bg-transparent py-3 text-sm outline-hidden disabled:cursor-not-allowed disabled:opacity-50"
              // cmdk's <CommandInput> would filter items; use a plain input so
              // AI ordering/visibility is respected verbatim.
              aria-label="Session description"
            />
          </div>

          <CommandList className="max-h-[70dvh] sm:max-h-[360px]">
            {error ? (
              <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
                <AlertTriangle className="size-5 text-destructive" />
                <p className="text-sm font-medium">Session search failed</p>
                <p className="max-w-md text-xs text-muted-foreground">
                  {error}
                </p>
                <p className="text-xs text-muted-foreground">
                  The fuzzy command palette (⌘K) is still available.
                </p>
              </div>
            ) : isLoading ? (
              <div className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                Ranking sessions…
              </div>
            ) : !hasSearched ? (
              <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                Type what a session was about (e.g. “jean followups”) and press
                Enter.
              </div>
            ) : results.length === 0 ? (
              <CommandEmpty>No matching sessions found.</CommandEmpty>
            ) : (
              <CommandGroup heading="Best matches">
                {results.map(({ match, location }) => (
                  <CommandItem
                    key={location.session.id}
                    value={location.session.id}
                    onSelect={() => handleSelect(location)}
                    className="items-start gap-2"
                  >
                    <MessageSquare className="mt-0.5 size-4 shrink-0 opacity-60" />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <div className="flex items-center gap-2">
                        <span className="truncate leading-snug">
                          {location.session.name}
                        </span>
                        <span
                          className={cn(
                            'shrink-0 rounded px-1 text-[10px] font-medium tabular-nums',
                            match.score >= 70
                              ? 'bg-green-500/15 text-green-600 dark:text-green-400'
                              : match.score >= 40
                                ? 'bg-yellow-500/15 text-yellow-600 dark:text-yellow-400'
                                : 'bg-muted text-muted-foreground'
                          )}
                        >
                          {match.score}%
                        </span>
                      </div>
                      <span className="truncate text-xs leading-snug text-muted-foreground">
                        {location.projectName} / {location.worktreeName}
                        {match.reason ? ` · ${match.reason}` : ''}
                      </span>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>

          {/*
            Honest-about-its-limits footer. Two things users can't otherwise see:
            (1) ranking runs on session titles/labels/project only — message
            bodies are never read, so "the session where I pasted that stack
            trace" won't match unless the title says so; (2) the backend caps the
            candidate corpus, so on large installs older sessions are out of
            scope. Stated subtly rather than hidden, so a miss is explainable.
          */}
          {!error && (
            <div className="text-muted-foreground border-t px-3 py-2 text-[11px] leading-snug">
              Ranked on session titles, labels and project — message contents
              aren’t read.
              {corpus && corpus.total > corpus.searched ? (
                <>
                  {' '}
                  Searched the {corpus.searched} most recent of {corpus.total}{' '}
                  sessions.
                </>
              ) : null}
            </div>
          )}
        </Command>
      </DialogContent>
    </Dialog>
  )
}

export default AiSessionPalette

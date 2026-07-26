// [strajk-fork] Full-text search across session transcripts (find in
// transcripts). Complements the metadata-only Cmd+P palette by searching the
// actual text of user prompts and assistant replies.
// See .strajk/customizations/xx-transcript-search.md.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { useUIStore } from '@/store/ui-store'
import { useAllSessions } from '@/services/chat'
import { useProjects } from '@/services/projects'
import {
  useTranscriptSearch,
  MIN_TRANSCRIPT_QUERY_LEN,
  type TranscriptSearchSessionResult,
} from '@/services/transcript-search'
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandItem,
} from '@/components/ui/command'
import { ProjectAvatar } from '@/components/ui/project-avatar'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  type SessionListItem,
  navigateToSession,
  formatRelativeTime,
} from '@/lib/session-utils'
import { cn } from '@/lib/utils'
import type { Project } from '@/types/projects'

/** cmdk filtering is disabled — the backend does the searching. */
const ACCEPT_ALL = () => 1

/** Split a query into non-empty terms for client-side snippet highlighting. */
function queryTerms(query: string): string[] {
  return query
    .trim()
    .split(/\s+/)
    .filter(t => t.length > 0)
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Highlights every (case-insensitive) occurrence of any `term` in `text`.
 * Substring-based to mirror the backend's literal match semantics — unlike the
 * fuzzy subsequence highlighter used for session names elsewhere.
 */
function HighlightTerms({
  text,
  terms,
}: {
  text: string
  terms: string[]
}): ReactNode {
  const active = terms.filter(t => t.length > 0)
  if (active.length === 0) return text
  // Longest-first so overlapping terms prefer the longer match.
  const pattern = active
    .slice()
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|')
  const parts = text.split(new RegExp(`(${pattern})`, 'ig'))
  return (
    <>
      {parts.map((part, i) =>
        // String.split with one capture group alternates non-match / match.
        i % 2 === 1 ? (
          <mark
            key={i}
            className="rounded-[2px] bg-yellow-400/40 text-inherit dark:bg-yellow-400/30"
          >
            {part}
          </mark>
        ) : (
          part
        )
      )}
    </>
  )
}

export function TranscriptSearchDialog() {
  const open = useUIStore(state => state.transcriptSearchOpen)
  const setOpen = useUIStore(state => state.setTranscriptSearchOpen)

  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  // Archived sessions are excluded by default; this opts them back in.
  const [includeArchived, setIncludeArchived] = useState(false)

  // Debounce so we don't fire a full-disk search on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 250)
    return () => clearTimeout(timer)
  }, [query])

  const { data: results = [], isFetching } = useTranscriptSearch(
    debouncedQuery,
    open,
    includeArchived
  )
  // Sessions provide the project/worktree context + navigation target. Loaded
  // lazily (only while the dialog is open).
  const { data: allSessions } = useAllSessions(open)
  const { data: projects = [] } = useProjects()

  const projectMap = useMemo(() => {
    const map = new Map<string, Project>()
    for (const p of projects) map.set(p.id, p)
    return map
  }, [projects])

  // Join backend results (keyed by sessionId) to full session context so we can
  // reuse the shared cross-project navigation.
  const sessionIndex = useMemo(() => {
    const map = new Map<string, SessionListItem>()
    if (!allSessions?.entries) return map
    for (const entry of allSessions.entries) {
      for (const session of entry.sessions) {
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

  const terms = useMemo(() => queryTerms(debouncedQuery), [debouncedQuery])

  // Only show results we can actually navigate to (skip orphaned data dirs not
  // present in any worktree index).
  const rows = useMemo(
    () =>
      results
        .map(result => ({ result, item: sessionIndex.get(result.sessionId) }))
        .filter(
          (r): r is { result: TranscriptSearchSessionResult; item: SessionListItem } =>
            r.item !== undefined
        ),
    [results, sessionIndex]
  )

  const handleOpenChange = useCallback(
    (next: boolean) => {
      setOpen(next)
      if (!next) setQuery('')
    },
    [setOpen]
  )

  const handleSelect = useCallback(
    (item: SessionListItem) => {
      setOpen(false)
      setQuery('')
      navigateToSession(item)
    },
    [setOpen]
  )

  const trimmed = debouncedQuery.trim()
  const tooShort = trimmed.length < MIN_TRANSCRIPT_QUERY_LEN
  // Distinguish "still typing / fetching first results" from "definitely empty".
  const showSearching = isFetching && rows.length === 0 && !tooShort

  return (
    <CommandDialog
      open={open}
      onOpenChange={handleOpenChange}
      title="Search transcripts"
      description="Full-text search across all session transcripts"
      className="top-4 translate-y-0 sm:top-[8%] sm:max-w-3xl sm:translate-y-0"
      disablePointerSelection
      filter={ACCEPT_ALL}
    >
      <div className="relative">
        <CommandInput
          placeholder="Search inside transcripts…"
          value={query}
          onValueChange={setQuery}
        />
        {isFetching && (
          <Loader2 className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
        )}
      </div>
      {/* Scope toggle. Sits outside CommandList so it isn't treated as a result
          row by cmdk's keyboard navigation. */}
      <div className="flex items-center justify-end gap-2 border-b px-3 py-1.5">
        <Checkbox
          id="transcript-search-include-archived"
          checked={includeArchived}
          onCheckedChange={checked => setIncludeArchived(checked === true)}
        />
        <Label
          htmlFor="transcript-search-include-archived"
          className="cursor-pointer text-xs font-normal text-muted-foreground"
        >
          Include archived
        </Label>
      </div>
      <CommandList className="max-h-[75vh]">
        {tooShort ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            Type at least {MIN_TRANSCRIPT_QUERY_LEN} characters to search
            transcripts.
          </div>
        ) : showSearching ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Searching transcripts…
          </div>
        ) : (
          <CommandEmpty>
            No transcripts match &ldquo;{trimmed}&rdquo;.
          </CommandEmpty>
        )}

        {rows.map(({ result, item }) => {
          const project = projectMap.get(item.projectId)
          const hiddenMatches = result.matchCount - result.matches.length
          return (
            <CommandItem
              key={result.sessionId}
              value={result.sessionId}
              onSelect={() => handleSelect(item)}
              className="flex-col items-stretch gap-1.5 py-2.5"
            >
              {/* Metadata header: session name (primary) + project/worktree
                  context (secondary), with match count + time pinned right.
                  No fixed columns — snippets below run full width. */}
              <div className="flex min-w-0 items-center gap-2">
                <span className="shrink-0">
                  <ProjectAvatar project={project} size={16} />
                </span>
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium">{item.session.name}</span>
                  {item.session.archived_at ? (
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                      (archived)
                    </span>
                  ) : null}
                  <span className="ml-2 text-xs text-muted-foreground">
                    {item.projectName}
                    {item.worktreeName ? ` · ${item.worktreeName}` : ''}
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground">
                  {result.matchCount}
                  {result.matchCount === 1 ? ' match' : ' matches'}
                </span>
                <span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                  {formatRelativeTime(item.session.updated_at)}
                </span>
              </div>

              {/* Full-width finding: snippets with query terms highlighted,
                  labelled by speaker. Left accent reads them as quoted content. */}
              <div className="space-y-1 border-l-2 border-border/60 pl-2.5">
                {result.matches.map((m, i) => (
                  <div
                    key={i}
                    className="text-xs leading-relaxed text-muted-foreground"
                  >
                    <span
                      className={cn(
                        'mr-2 font-medium uppercase tracking-wide',
                        m.role === 'user'
                          ? 'text-blue-500 dark:text-blue-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      )}
                    >
                      {m.role === 'user' ? 'You' : 'AI'}
                    </span>
                    <span className="break-words">
                      <HighlightTerms text={m.snippet} terms={terms} />
                    </span>
                  </div>
                ))}
                {hiddenMatches > 0 && (
                  <div className="text-[11px] text-muted-foreground/70">
                    +{hiddenMatches} more{' '}
                    {hiddenMatches === 1 ? 'match' : 'matches'} in this session
                  </div>
                )}
              </div>
            </CommandItem>
          )
        })}
      </CommandList>
    </CommandDialog>
  )
}

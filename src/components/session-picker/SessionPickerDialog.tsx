import { useEffect, useState, useCallback, useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { cn } from '@/lib/utils'
import { invoke } from '@/lib/transport'
import { useUIStore, type SessionPickerMode } from '@/store/ui-store'
import { useSessionBookmarksStore } from '@/store/session-bookmarks-store'
import { useChatStore } from '@/store/chat-store'
import { useAllSessions } from '@/services/chat'
import { useProjects } from '@/services/projects'
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandItem,
} from '@/components/ui/command'
import { SessionRow } from './session-row'
import {
  type SessionListItem,
  isActionable,
  isSaved,
  isUnread,
  navigateToSession,
} from '@/lib/session-utils'
import {
  canDetachSessionToWindow,
  detachSessionListItem,
} from '@/lib/session-detach'
import type { Project } from '@/types/projects'

// [strajk-fork] Finished leads because it's the notification center — the tab you
// most often open to triage. "History" is surfaced as "Recent" (clearer than the
// generic "History"); the internal mode key stays `history` to avoid churn.
// Bookmarks is the RTS control-group roster (slots 1-9). See xx-session-surfaces.md
// and xx-session-bookmarks.md.
const TAB_ORDER: SessionPickerMode[] = [
  'finished',
  'history',
  'saved',
  'bookmarks',
]
const TAB_LABELS: Record<SessionPickerMode, string> = {
  finished: 'Finished',
  history: 'Recent',
  saved: 'Saved',
  bookmarks: 'Bookmarks',
}
const TAB_PLACEHOLDERS: Record<SessionPickerMode, string> = {
  finished: 'Search finished...',
  history: 'Search all sessions...',
  saved: 'Search saved...',
  bookmarks: 'Search bookmarks...',
}
const TAB_EMPTY: Record<SessionPickerMode, string> = {
  finished: 'No sessions with activity.',
  history: 'No sessions found.',
  saved: 'No saved sessions. Save one for later from its context menu.',
  bookmarks: 'No bookmarks. Press Option+1–9 on a session to assign a slot.',
}

// cmdk dedupes items by `value`, so append the session id to guarantee
// uniqueness (many sessions share a name like "Update dependency").
function rowValue(item: SessionListItem): string {
  return `${item.session.name} ${item.worktreeName} ${item.projectName} ${item.session.id}`
}

export function SessionPickerDialog(): React.ReactElement {
  const open = useUIStore(state => state.sessionHistoryOpen)
  const setOpen = useUIStore(state => state.setSessionHistoryOpen)
  const mode = useUIStore(state => state.sessionPickerMode)
  const setMode = useUIStore(state => state.setSessionPickerMode)

  const [search, setSearch] = useState('')
  const queryClient = useQueryClient()

  const { data: allSessions } = useAllSessions(open)
  const { data: projects = [] } = useProjects()
  const bookmarks = useSessionBookmarksStore(state => state.bookmarks)

  // [strajk-fork] The session the user is currently viewing. We hide it from the
  // Recent/Finished lists because the picker is for jumping *elsewhere* — offering
  // to navigate to the session you're already on is noise. Session ids are globally
  // unique, so matching on id alone is sufficient. See xx-session-surfaces.md.
  const activeSessionId = useChatStore(state =>
    state.activeWorktreeId
      ? state.activeSessionIds[state.activeWorktreeId]
      : undefined
  )

  const projectMap = useMemo(() => {
    const map = new Map<string, Project>()
    for (const p of projects) map.set(p.id, p)
    return map
  }, [projects])

  const toItem = useCallback(
    (entry: {
      project_id: string
      project_name: string
      worktree_id: string
      worktree_name: string
      worktree_path: string
      sessions: SessionListItem['session'][]
    }): SessionListItem[] =>
      entry.sessions.map(session => ({
        session,
        projectId: entry.project_id,
        projectName: entry.project_name,
        worktreeId: entry.worktree_id,
        worktreeName: entry.worktree_name,
        worktreePath: entry.worktree_path,
      })),
    []
  )

  // History = all non-archived, recency desc.
  const historyItems = useMemo((): SessionListItem[] => {
    if (!allSessions?.entries) return []
    const result: SessionListItem[] = []
    for (const entry of allSessions.entries) {
      for (const item of toItem(entry)) {
        if (item.session.archived_at) continue
        if (item.session.id === activeSessionId) continue
        result.push(item)
      }
    }
    return result.sort((a, b) => b.session.updated_at - a.session.updated_at)
  }, [allSessions, toItem, activeSessionId])

  // Finished = actionable sessions, unread first then read, each recency desc.
  const finishedLive = useMemo((): SessionListItem[] => {
    if (!allSessions?.entries) return []
    const unread: SessionListItem[] = []
    const read: SessionListItem[] = []
    for (const entry of allSessions.entries) {
      for (const item of toItem(entry)) {
        if (!isActionable(item.session)) continue
        if (item.session.id === activeSessionId) continue
        ;(isUnread(item.session) ? unread : read).push(item)
      }
    }
    const byUpdated = (a: SessionListItem, b: SessionListItem) =>
      b.session.updated_at - a.session.updated_at
    return [...unread.sort(byUpdated), ...read.sort(byUpdated)]
  }, [allSessions, toItem, activeSessionId])

  // [strajk-fork] Saved = sessions the user parked for later, most-recently-saved
  // first. isSaved() already excludes archived sessions. See xx-saved-sessions.md.
  const savedItems = useMemo((): SessionListItem[] => {
    if (!allSessions?.entries) return []
    const result: SessionListItem[] = []
    for (const entry of allSessions.entries) {
      for (const item of toItem(entry)) {
        if (!isSaved(item.session)) continue
        result.push(item)
      }
    }
    return result.sort(
      (a, b) => (b.session.saved_at ?? 0) - (a.session.saved_at ?? 0)
    )
  }, [allSessions, toItem])

  // Bookmarks = occupied slots 1-9, in slot order. Keep the current session
  // visible: this is a roster of assignments, not a jump-elsewhere list.
  const bookmarkItems = useMemo((): {
    item: SessionListItem
    slot: number
  }[] => {
    if (!allSessions?.entries) return []
    const byId = new Map<string, SessionListItem>()
    for (const entry of allSessions.entries) {
      for (const item of toItem(entry)) {
        byId.set(item.session.id, item)
      }
    }
    const rows: { item: SessionListItem; slot: number }[] = []
    for (let slot = 1; slot <= 9; slot++) {
      const sessionId = bookmarks[slot]
      if (!sessionId) continue
      const item = byId.get(sessionId)
      if (item) rows.push({ item, slot })
    }
    return rows
  }, [allSessions, toItem, bookmarks])

  // Snapshot the finished list on entry so rows don't yank out from under the
  // user when a session's status flips mid-interaction (e.g. a queued prompt
  // restarts a session). Only captured once per finished-tab visit.
  const [finishedSnapshot, setFinishedSnapshot] = useState<
    SessionListItem[] | null
  >(null)
  const [locallyReadIds, setLocallyReadIds] = useState<Set<string>>(
    () => new Set()
  )

  useEffect(() => {
    if (open && mode === 'finished') {
      setFinishedSnapshot(prev => prev ?? finishedLive)
    }
  }, [open, mode, finishedLive])
  useEffect(() => {
    // Recapture fresh next time the finished tab is entered.
    if (mode !== 'finished') setFinishedSnapshot(null)
  }, [mode])
  useEffect(() => {
    if (!open) {
      setFinishedSnapshot(null)
      setLocallyReadIds(new Set())
      setSearch('')
    }
  }, [open])

  // Keep the top (best-scored) match flush under the search input. cmdk re-sorts
  // the list best-match-first on every keystroke, and its own scroll-into-view
  // races that re-sort across its internal multi-pass scheduler — so it can leave
  // the list scrolled a fraction past the first row, hiding it behind the input
  // (you had to scroll up to see it). Forcing scrollTop to 0 on the next frame,
  // after cmdk's scheduler has settled, guarantees the top result is visible.
  // The list is the sole scroll container, so this can't hide anything valid.
  useEffect(() => {
    if (!open) return
    const id = requestAnimationFrame(() => {
      const list = document.querySelector<HTMLElement>('[cmdk-list]')
      if (list) list.scrollTop = 0
    })
    return () => cancelAnimationFrame(id)
  }, [search, mode, open])

  const finishedItems = finishedSnapshot ?? finishedLive
  const items =
    mode === 'history'
      ? historyItems
      : mode === 'saved'
        ? savedItems
        : mode === 'bookmarks'
          ? bookmarkItems.map(row => row.item)
          : finishedItems
  const bookmarkSlotById = useMemo(() => {
    const map = new Map<string, number>()
    for (const row of bookmarkItems) map.set(row.item.session.id, row.slot)
    return map
  }, [bookmarkItems])

  const itemMap = useMemo(() => {
    const map = new Map<string, SessionListItem>()
    for (const item of items) map.set(rowValue(item), item)
    return map
  }, [items])

  const unreadInFinished = useMemo(
    () =>
      finishedItems.filter(
        item => isUnread(item.session) && !locallyReadIds.has(item.session.id)
      ).length,
    [finishedItems, locallyReadIds]
  )

  const detachAvailable = canDetachSessionToWindow()

  const handleSelect = useCallback(
    (item: SessionListItem) => {
      setOpen(false)
      // navigateToSession marks the session opened (read) via setActiveSession.
      navigateToSession(item)
    },
    [setOpen]
  )

  const handleDetach = useCallback(
    async (item: SessionListItem) => {
      const detached = await detachSessionListItem(item)
      if (detached) setOpen(false)
    },
    [setOpen]
  )

  const handleMarkAllRead = useCallback(async () => {
    const ids = finishedItems
      .filter(
        item => isUnread(item.session) && !locallyReadIds.has(item.session.id)
      )
      .map(item => item.session.id)
    if (ids.length === 0) return
    // Dim them in place immediately, then persist and reconcile the cache.
    setLocallyReadIds(prev => {
      const next = new Set(prev)
      for (const id of ids) next.add(id)
      return next
    })
    try {
      if (ids.length === 1) {
        await invoke('set_session_last_opened', { sessionId: ids[0] })
      } else {
        await invoke('set_sessions_last_opened_bulk', { sessionIds: ids })
      }
    } finally {
      queryClient.invalidateQueries({ queryKey: ['all-sessions'] })
    }
  }, [finishedItems, locallyReadIds, queryClient])

  // Shift+Enter detaches the highlighted row. Handled on the input so we can
  // stop cmdk's default Enter (which would open the session) before it fires.
  //
  // We read the highlighted row from the DOM rather than tracking it in React
  // state. cmdk owns the selection here (uncontrolled) on purpose: controlling
  // cmdk's `value` made it scroll to the *previous* selection on every keystroke
  // (the value round-trips through React async, so cmdk's scroll-into-view fires
  // against the stale selection while the re-sort has already moved rows), which
  // left the top result hidden behind the search input. Uncontrolled cmdk
  // re-selects and scrolls to the top match itself.
  const handleInputKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && e.shiftKey && detachAvailable) {
        const selected = document.querySelector<HTMLElement>(
          '[cmdk-list] [cmdk-item][aria-selected="true"]'
        )
        const value = selected?.getAttribute('data-value')
        const target = value ? itemMap.get(value) : undefined
        if (target) {
          e.preventDefault()
          e.stopPropagation()
          void handleDetach(target)
        }
      }
    },
    [detachAvailable, itemMap, handleDetach]
  )

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Sessions"
      description="Browse and search sessions across all projects"
      className="top-4 translate-y-0 sm:top-[8%] sm:translate-y-0 sm:max-w-3xl"
      disablePointerSelection
    >
      {/* Tabs */}
      <div className="flex items-center gap-1 border-b px-2 py-1.5">
        {TAB_ORDER.map(m => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={cn(
              'rounded px-2 py-1 text-xs font-medium transition-colors',
              mode === m
                ? 'bg-accent text-accent-foreground'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {TAB_LABELS[m]}
            {m === 'finished' && unreadInFinished > 0 && (
              <span className="ml-1.5 rounded-full bg-yellow-400/20 px-1.5 text-[10px] text-yellow-500">
                {unreadInFinished}
              </span>
            )}
            {m === 'saved' && savedItems.length > 0 && (
              <span className="ml-1.5 rounded-full bg-blue-400/20 px-1.5 text-[10px] text-blue-500">
                {savedItems.length}
              </span>
            )}
            {m === 'bookmarks' && bookmarkItems.length > 0 && (
              <span className="ml-1.5 rounded-full bg-primary/15 px-1.5 text-[10px] text-primary">
                {bookmarkItems.length}
              </span>
            )}
          </button>
        ))}
        {mode === 'finished' && unreadInFinished > 0 && (
          <button
            type="button"
            onClick={handleMarkAllRead}
            className="ml-auto text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            Mark all read
          </button>
        )}
      </div>

      {/* autoFocus so typing starts immediately — without it Radix's focus scope
          lands on the first tab button above, not the input. */}
      <CommandInput
        autoFocus
        placeholder={TAB_PLACEHOLDERS[mode]}
        value={search}
        onValueChange={setSearch}
        onKeyDown={handleInputKeyDown}
      />
      <CommandList className="max-h-[80vh]">
        <CommandEmpty>{TAB_EMPTY[mode]}</CommandEmpty>
        {items.map(item => {
          const dimmed =
            mode === 'finished' &&
            (!isUnread(item.session) || locallyReadIds.has(item.session.id))
          return (
            <CommandItem
              key={`${item.worktreeId}-${item.session.id}`}
              value={rowValue(item)}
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
                highlightQuery={search}
                dimmed={dimmed}
                detachAvailable={detachAvailable}
                onDetach={() => void handleDetach(item)}
                slot={
                  mode === 'bookmarks'
                    ? bookmarkSlotById.get(item.session.id)
                    : undefined
                }
              />
            </CommandItem>
          )
        })}
      </CommandList>
    </CommandDialog>
  )
}

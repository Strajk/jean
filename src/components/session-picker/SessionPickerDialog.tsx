import { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { cn } from '@/lib/utils'
import { invoke } from '@/lib/transport'
import { useUIStore } from '@/store/ui-store'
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

type PickerMode = 'history' | 'finished' | 'saved'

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
  const [commandValue, setCommandValue] = useState('')
  const queryClient = useQueryClient()

  const { data: allSessions } = useAllSessions(open)
  const { data: projects = [] } = useProjects()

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
        result.push(item)
      }
    }
    return result.sort((a, b) => b.session.updated_at - a.session.updated_at)
  }, [allSessions, toItem])

  // Finished = actionable sessions, unread first then read, each recency desc.
  const finishedLive = useMemo((): SessionListItem[] => {
    if (!allSessions?.entries) return []
    const unread: SessionListItem[] = []
    const read: SessionListItem[] = []
    for (const entry of allSessions.entries) {
      for (const item of toItem(entry)) {
        if (!isActionable(item.session)) continue
        ;(isUnread(item.session) ? unread : read).push(item)
      }
    }
    const byUpdated = (a: SessionListItem, b: SessionListItem) =>
      b.session.updated_at - a.session.updated_at
    return [...unread.sort(byUpdated), ...read.sort(byUpdated)]
  }, [allSessions, toItem])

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

  const finishedItems = finishedSnapshot ?? finishedLive
  const items =
    mode === 'history'
      ? historyItems
      : mode === 'saved'
        ? savedItems
        : finishedItems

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
  const handleInputKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && e.shiftKey && detachAvailable) {
        const target = itemMap.get(commandValue)
        if (target) {
          e.preventDefault()
          e.stopPropagation()
          void handleDetach(target)
        }
      }
    },
    [detachAvailable, itemMap, commandValue, handleDetach]
  )

  // Reset the highlighted value when the visible list changes so Shift+Enter
  // never targets a stale row.
  const listSignature = useRef('')
  useEffect(() => {
    const sig = `${mode}:${items[0] ? rowValue(items[0]) : ''}`
    if (sig !== listSignature.current) {
      listSignature.current = sig
      if (items[0]) setCommandValue(rowValue(items[0]))
    }
  }, [mode, items])

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Sessions"
      description="Browse and search sessions across all projects"
      className="top-4 translate-y-0 sm:top-[50%] sm:translate-y-[-50%] sm:max-w-3xl"
      disablePointerSelection
      commandValue={commandValue}
      onCommandValueChange={setCommandValue}
    >
      {/* Tabs */}
      <div className="flex items-center gap-1 border-b px-2 py-1.5">
        {(['history', 'finished', 'saved'] as PickerMode[]).map(m => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={cn(
              'rounded px-2 py-1 text-xs font-medium capitalize transition-colors',
              mode === m
                ? 'bg-accent text-accent-foreground'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {m}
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
        placeholder={
          mode === 'history'
            ? 'Search all sessions...'
            : mode === 'saved'
              ? 'Search saved...'
              : 'Search finished...'
        }
        value={search}
        onValueChange={setSearch}
        onKeyDown={handleInputKeyDown}
      />
      <CommandList className="max-h-[min(70vh,800px)]">
        <CommandEmpty>
          {mode === 'history'
            ? 'No sessions found.'
            : mode === 'saved'
              ? 'No saved sessions. Save one for later from its context menu.'
              : 'No sessions with activity.'}
        </CommandEmpty>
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
              />
            </CommandItem>
          )
        })}
      </CommandList>
    </CommandDialog>
  )
}

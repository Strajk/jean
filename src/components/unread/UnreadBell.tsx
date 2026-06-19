import { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import { BellDot, Loader2, CheckCircle2 } from 'lucide-react'
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from '@/components/ui/popover'
import { Kbd } from '@/components/ui/kbd'
import { cn } from '@/lib/utils'
import { invoke } from '@/lib/transport'
import { useQueryClient } from '@tanstack/react-query'
import { useAllSessions } from '@/services/chat'
import { usePreferences } from '@/services/preferences'
import { useProjectsStore } from '@/store/projects-store'
import { useChatStore } from '@/store/chat-store'
import { useUIStore } from '@/store/ui-store'
import { useUnreadCount } from './useUnreadCount'
import { formatShortcutDisplay } from '@/types/keybindings'
import type { Session } from '@/types/chat'
import { useIsMobile } from '@/hooks/use-mobile'
import { isNativeApp } from '@/lib/environment'
import {
  type SessionListItem,
  isUnread,
  isActionable,
  formatRelativeTime,
  getSessionStatus,
} from '@/lib/session-utils'
import { detachSessionListItem } from '@/lib/session-detach'

interface UnreadBellProps {
  title: string
  hideTitle?: boolean
}

export function UnreadBell({ title, hideTitle }: UnreadBellProps) {
  const [open, setOpen] = useState(false)
  const [focusedIndex, setFocusedIndex] = useState(-1)
  const [snapshotItems, setSnapshotItems] = useState<SessionListItem[] | null>(
    null
  )
  const [optimisticallyReadIds, setOptimisticallyReadIds] = useState<
    Set<string>
  >(() => new Set())
  const contentRef = useRef<HTMLDivElement>(null)
  const isMobile = useIsMobile()
  const showDesktopKeyboardAffordances = isNativeApp() && !isMobile
  const queryClient = useQueryClient()
  const unreadCount = useUnreadCount()
  const { data: preferences } = usePreferences()
  const animationEnabled =
    preferences?.finished_session_animation_enabled ?? true
  const { data: allSessions, isLoading } = useAllSessions(open)

  // Split actionable sessions into unread (top, full opacity) and read (bottom, dimmed)
  const { unreadItems, readItems } = useMemo(() => {
    if (!allSessions) {
      return {
        unreadItems: [] as SessionListItem[],
        readItems: [] as SessionListItem[],
      }
    }

    const unread: SessionListItem[] = []
    const read: SessionListItem[] = []
    for (const entry of allSessions.entries) {
      for (const session of entry.sessions) {
        if (!isActionable(session)) continue
        const item: SessionListItem = {
          session,
          projectId: entry.project_id,
          projectName: entry.project_name,
          worktreeId: entry.worktree_id,
          worktreeName: entry.worktree_name,
          worktreePath: entry.worktree_path,
        }
        if (isUnread(session) && !optimisticallyReadIds.has(session.id)) {
          unread.push(item)
        } else {
          read.push(item)
        }
      }
    }

    const byUpdated = (a: SessionListItem, b: SessionListItem) =>
      b.session.updated_at - a.session.updated_at
    return {
      unreadItems: unread.sort(byUpdated),
      readItems: read.sort(byUpdated),
    }
  }, [allSessions, optimisticallyReadIds])

  const liveItems = useMemo(
    () => [...unreadItems, ...readItems],
    [unreadItems, readItems]
  )

  // Items rendered inside the popover. While open, prefer the snapshot taken at
  // open time so a queued prompt restarting a session (status flip → unread=false)
  // does not yank items out from under the user mid-interaction.
  const displayItems = open && snapshotItems ? snapshotItems : liveItems
  const displayUnreadCount = useMemo(
    () => displayItems.filter(
      item => isUnread(item.session) && !optimisticallyReadIds.has(item.session.id)
    ).length,
    [displayItems, optimisticallyReadIds]
  )

  // Listen for command palette event to open the popover
  useEffect(() => {
    const handler = () => setOpen(true)
    window.addEventListener('command:open-unread-sessions', handler)
    return () =>
      window.removeEventListener('command:open-unread-sessions', handler)
  }, [])

  // Invalidate cache each time popover opens
  useEffect(() => {
    if (open) {
      queryClient.invalidateQueries({ queryKey: ['all-sessions'] })
      setFocusedIndex(0)
      // Snapshot fallback: if popover was opened via command palette / external
      // event (bypassing handleOpenChange), seed the snapshot here so subsequent
      // status flips can't drain the rendered list. No-op if already set.
      setSnapshotItems(prev => prev ?? liveItems)
    }
    // liveItems intentionally omitted: snapshot only on open transition.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, queryClient])

  // Invalidate when any session is opened (so the count stays fresh)
  useEffect(() => {
    const handler = () =>
      queryClient.invalidateQueries({ queryKey: ['all-sessions'] })
    window.addEventListener('session-opened', handler)
    return () => window.removeEventListener('session-opened', handler)
  }, [queryClient])

  // Clear snapshot AND optimistic-read ids when the popover fully closes.
  //
  // `optimisticallyReadIds` is write-only (nothing ever removes ids), so if it
  // survives across opens it permanently desyncs the two count sources: the
  // open view (`displayUnreadCount` + the unread/read split) subtracts the set,
  // while the closed trigger count from `useUnreadCount` ignores it. A session
  // that was read earlier but later regains activity (genuinely unread again)
  // then stays suppressed only in the open view — header shows N, opening shows
  // fewer items and a lower count, closing restores N. The set only needs to
  // live for one open interaction (instant feedback before the ['all-sessions']
  // cache reconciles via optimistic setQueryData + refetch-on-open), so scoping
  // it to the open lifetime keeps both counts reading from the same cache.
  useEffect(() => {
    if (!open) {
      setSnapshotItems(null)
      setOptimisticallyReadIds(new Set())
    }
  }, [open])

  // Prune deleted sessions from the open snapshot. A session removed from the
  // live ['all-sessions'] data (closed/archived/worktree deleted) is dropped,
  // while a row that merely flipped status stays present in `entries` — so this
  // does not reintroduce the mid-interaction yank the snapshot prevents.
  useEffect(() => {
    if (!open || !allSessions) return
    const liveIds = new Set(
      allSessions.entries.flatMap(e => e.sessions.map(s => s.id))
    )
    setSnapshotItems(prev =>
      prev ? prev.filter(item => liveIds.has(item.session.id)) : prev
    )
    // snapshotItems intentionally omitted to avoid a self-triggering loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allSessions, open])

  const markSessionsReadOptimistically = useCallback(
    (sessionIds: string[]) => {
      setOptimisticallyReadIds(prev => {
        const next = new Set(prev)
        for (const sessionId of sessionIds) next.add(sessionId)
        return next
      })
      const now = Math.floor(Date.now() / 1000)
      const sessionIdSet = new Set(sessionIds)
      queryClient.setQueryData(['all-sessions'], old => {
        if (!old) return old
        const data = old as { entries?: { sessions?: Session[] }[] }
        if (!data.entries) return old
        return {
          ...data,
          entries: data.entries.map(entry => ({
            ...entry,
            sessions: (entry.sessions ?? []).map(session =>
              sessionIdSet.has(session.id)
                ? { ...session, last_opened_at: now }
                : session
            ),
          })),
        }
      })
    },
    [queryClient]
  )

  const markSessionsOpened = useCallback(
    async (sessionIds: string[]) => {
      const ids = [...new Set(sessionIds)].filter(Boolean)
      if (ids.length === 0) return

      const idSet = new Set(ids)
      const now = Math.floor(Date.now() / 1000)
      setSnapshotItems(prev =>
        prev
          ? prev.map(item =>
              idSet.has(item.session.id)
                ? {
                    ...item,
                    session: { ...item.session, last_opened_at: now },
                  }
                : item
            )
          : prev
      )
      markSessionsReadOptimistically(ids)

      try {
        if (ids.length === 1) {
          await invoke('set_session_last_opened', { sessionId: ids[0] })
        } else {
          await invoke('set_sessions_last_opened_bulk', { sessionIds: ids })
        }
      } catch {
        // Cache invalidation below will reconcile optimistic state.
      } finally {
        queryClient.invalidateQueries({ queryKey: ['all-sessions'] })
        window.dispatchEvent(
          new CustomEvent('session-opened', { detail: { sessionIds: ids } })
        )
      }
    },
    [markSessionsReadOptimistically, queryClient]
  )

  const handleMarkAllRead = useCallback(async () => {
    const ids = displayItems
      .filter(
        item => isUnread(item.session) && !optimisticallyReadIds.has(item.session.id)
      )
      .map(item => item.session.id)
    await markSessionsOpened(ids)
  }, [displayItems, markSessionsOpened])

  const handleMarkOneRead = useCallback(
    async (item: SessionListItem) => {
      if (!isUnread(item.session) || optimisticallyReadIds.has(item.session.id)) return
      await markSessionsOpened([item.session.id])
      // Adjust focus: stay at same index or move up if at end
      setFocusedIndex(i => {
        const newTotal = displayItems.length - 1
        if (newTotal <= 0) return -1
        return Math.min(i, newTotal - 1)
      })
    },
    [displayItems.length, markSessionsOpened, optimisticallyReadIds]
  )

  const handleDetach = useCallback(async (item: SessionListItem) => {
    const detached = await detachSessionListItem(item)
    if (detached) setOpen(false)
  }, [])

  const handleSelect = useCallback(
    (item: SessionListItem) => {
      const { selectedProjectId, selectProject } = useProjectsStore.getState()
      const { setActiveSession, clearActiveWorktree, setLastOpenedForProject } =
        useChatStore.getState()

      if (selectedProjectId !== item.projectId) {
        selectProject(item.projectId)
      }

      // Navigate to ProjectCanvasView (no-op if already there)
      clearActiveWorktree()
      setActiveSession(item.worktreeId, item.session.id, {
        markOpened: false,
      })
      setLastOpenedForProject(item.projectId, item.worktreeId, item.session.id)

      // Queue auto-open via store so it survives lazy-mount + Suspense + remount.
      // ProjectCanvasView consumes pendingAutoOpenSessionIds in its own effect.
      useUIStore
        .getState()
        .markWorktreeForAutoOpenSession(item.worktreeId, item.session.id)

      // Mark read AFTER auto-open is queued so unreadCount->0 unmount can't race
      // the modal-open path. Bell popover closes via setOpen(false) below.
      void markSessionsOpened([item.session.id])
      setOpen(false)
    },
    [markSessionsOpened]
  )

  const handleTriggerClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      // Single unread session: navigate directly. Captures session id at click
      // time, immune to status flips that would otherwise drop unreadCount→0
      // and unmount the popover before the user can pick the item.
      const only = unreadItems.length === 1 ? unreadItems[0] : null
      if (only) {
        e.preventDefault()
        handleSelect(only)
        return
      }
      setSnapshotItems(liveItems)
    },
    [unreadItems, liveItems, handleSelect]
  )

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (next) setSnapshotItems(liveItems)
      setOpen(next)
    },
    [liveItems]
  )

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const total = displayItems.length
      if (!total) return

      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault()
          setFocusedIndex(i => (i < 0 ? 0 : Math.min(i + 1, total - 1)))
          break
        case 'ArrowUp':
          e.preventDefault()
          setFocusedIndex(i => (i < 0 ? 0 : Math.max(i - 1, 0)))
          break
        case 'Enter':
          e.preventDefault()
          if (focusedIndex >= 0 && displayItems[focusedIndex]) {
            if (e.shiftKey && isNativeApp()) {
              void handleDetach(displayItems[focusedIndex])
            } else {
              handleSelect(displayItems[focusedIndex])
            }
          }
          break
        case 'Backspace':
        case 'r':
        case 'R':
          if (!showDesktopKeyboardAffordances) break
          e.preventDefault()
          if (focusedIndex >= 0 && displayItems[focusedIndex]) {
            handleMarkOneRead(displayItems[focusedIndex])
          }
          break
      }
    },
    [
      displayItems,
      focusedIndex,
      handleSelect,
      handleDetach,
      handleMarkOneRead,
      showDesktopKeyboardAffordances,
    ]
  )

  // Scroll focused item into view
  useEffect(() => {
    if (focusedIndex < 0) return
    document
      .querySelector(`[data-unread-index="${focusedIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [focusedIndex])

  const showUnreadTrigger = unreadCount > 0 || (open && displayUnreadCount > 0)
  const triggerUnreadCount = open ? displayUnreadCount : unreadCount

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        {showUnreadTrigger ? (
          <div>
            <button
              type="button"
              onClick={handleTriggerClick}
              className="relative z-[1] flex items-center gap-1.5 truncate rounded-md bg-background px-1.5 text-sm font-medium text-yellow-400 cursor-pointer"
            >
              <BellDot
                className={cn(
                  'h-3.5 w-3.5 shrink-0',
                  animationEnabled &&
                    'animate-[bell-ring_2s_ease-in-out_infinite]'
                )}
              />
              {/* On mobile, space is premium: show just the count, drop the
                  "finished session(s)" label */}
              {isMobile ? (
                triggerUnreadCount
              ) : (
                <>
                  {triggerUnreadCount} finished{' '}
                  {triggerUnreadCount === 1 ? 'session' : 'sessions'}
                </>
              )}
              {showDesktopKeyboardAffordances && (
                <Kbd className="ml-1 h-4 px-1 text-[10px] opacity-60">
                  {formatShortcutDisplay('mod+shift+f')}
                </Kbd>
              )}
            </button>
          </div>
        ) : hideTitle ? (
          <span className="sr-only" />
        ) : (
          <button
            type="button"
            onClick={handleTriggerClick}
            className="block truncate text-sm font-medium text-foreground/80 cursor-pointer"
          >
            {title}
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent
        ref={contentRef}
        align="center"
        sideOffset={6}
        className="w-[min(440px,calc(100vw-2rem))] p-0"
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        onEscapeKeyDown={e => e.stopPropagation()}
        onOpenAutoFocus={e => {
          e.preventDefault()
          contentRef.current?.focus()
        }}
      >
        {/* Mark all read */}
        {displayUnreadCount > 0 && (
          <div className="flex items-center justify-end px-3 py-1.5 border-b">
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              Mark all read
            </button>
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          </div>
        ) : displayItems.length === 0 ? (
          <div className="text-center py-6 text-muted-foreground text-xs">
            No sessions with activity
          </div>
        ) : (
          <div className="max-h-[min(400px,60vh)] overflow-y-auto p-1">
            {displayItems.map((item, idx) => {
              const status = getSessionStatus(item.session)
              const StatusIcon = status?.icon ?? CheckCircle2
              const isRead = !isUnread(item.session) || optimisticallyReadIds.has(item.session.id)

              return (
                <button
                  key={item.session.id}
                  type="button"
                  data-unread-index={idx}
                  onClick={event => {
                    if (event.shiftKey && isNativeApp()) {
                      void handleDetach(item)
                      return
                    }
                    handleSelect(item)
                  }}
                  onMouseEnter={() => setFocusedIndex(idx)}
                  title={
                    showDesktopKeyboardAffordances
                      ? 'Click to open, Shift-click to detach'
                      : undefined
                  }
                  className={cn(
                    'w-full text-left px-2 py-1.5 rounded-md hover:bg-accent/50 transition-colors cursor-pointer flex items-start gap-2',
                    focusedIndex === idx && 'bg-accent',
                    isRead && 'opacity-50'
                  )}
                >
                  <StatusIcon
                    className={cn(
                      'h-3.5 w-3.5 shrink-0 mt-0.5',
                      status?.className ?? 'text-muted-foreground'
                    )}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground/50 shrink-0">
                        {item.projectName}
                      </span>
                      <span className="text-[11px] text-muted-foreground/40 shrink-0 ml-auto">
                        {formatRelativeTime(item.session.updated_at)}
                      </span>
                      {showDesktopKeyboardAffordances &&
                        focusedIndex === idx &&
                        !isRead && (
                          <Kbd
                            className="h-4 min-w-4 px-1 text-[10px] opacity-70"
                            title="Press R to mark read"
                          >
                            R
                          </Kbd>
                        )}
                    </div>
                    <span className="text-[13px] truncate block">
                      {item.session.name}
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

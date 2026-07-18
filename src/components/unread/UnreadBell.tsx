import { useMemo, useCallback } from 'react'
import { BellDot } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Kbd } from '@/components/ui/kbd'
import { useAllSessions } from '@/services/chat'
import { usePreferences } from '@/services/preferences'
import { useUIStore } from '@/store/ui-store'
import { useUnreadCount } from './useUnreadCount'
import { formatShortcutDisplay } from '@/types/keybindings'
import { useIsMobile } from '@/hooks/use-mobile'
import { isNativeApp } from '@/lib/environment'
import {
  type SessionListItem,
  isUnread,
  navigateToSession,
} from '@/lib/session-utils'

interface UnreadBellProps {
  title: string
  hideTitle?: boolean
}

/**
 * [STRAJK FORK] Titlebar "N finished sessions" badge. This is now a pure trigger:
 * the actual list lives in the unified session picker (Finished tab). Clicking the
 * badge (or Cmd+Shift+F) opens that dialog; the single-unread fast-path jumps
 * straight to the one session so a lone notification is one click away.
 */
export function UnreadBell({ title, hideTitle }: UnreadBellProps) {
  const isMobile = useIsMobile()
  const showDesktopKeyboardAffordances = isNativeApp() && !isMobile
  const unreadCount = useUnreadCount()
  // Finished-session badge animation is user-toggleable (issue #521/#607).
  const { data: preferences } = usePreferences()
  const animationEnabled =
    preferences?.finished_session_animation_enabled ?? true
  // Shared cache with useUnreadCount — already warm, so this is cheap.
  const { data: allSessions } = useAllSessions(true)

  const unreadItems = useMemo((): SessionListItem[] => {
    if (!allSessions) return []
    const items: SessionListItem[] = []
    for (const entry of allSessions.entries) {
      for (const session of entry.sessions) {
        if (!isUnread(session)) continue
        items.push({
          session,
          projectId: entry.project_id,
          projectName: entry.project_name,
          worktreeId: entry.worktree_id,
          worktreeName: entry.worktree_name,
          worktreePath: entry.worktree_path,
        })
      }
    }
    return items
  }, [allSessions])

  const handleClick = useCallback(() => {
    // Exactly one unread → navigate straight to it (captured at click time so a
    // status flip can't drop the count and unmount us before the user acts).
    const only = unreadItems.length === 1 ? unreadItems[0] : undefined
    if (only) {
      navigateToSession(only)
      return
    }
    useUIStore.getState().setSessionPickerMode('finished')
    useUIStore.getState().setSessionHistoryOpen(true)
  }, [unreadItems])

  if (unreadCount > 0) {
    return (
      <div className={animationEnabled ? 'card-border-spin' : undefined}>
        <button
          type="button"
          onClick={handleClick}
          className="relative z-[1] flex items-center gap-1.5 truncate rounded-md bg-background px-1.5 text-sm font-medium text-yellow-400 cursor-pointer"
        >
          <BellDot
            className={cn(
              'h-3.5 w-3.5 shrink-0',
              animationEnabled && 'animate-[bell-ring_2s_ease-in-out_infinite]'
            )}
          />
          {/* On mobile, space is premium: show just the count. */}
          {isMobile ? (
            unreadCount
          ) : (
            <>
              {unreadCount} finished{' '}
              {unreadCount === 1 ? 'session' : 'sessions'}
            </>
          )}
          {showDesktopKeyboardAffordances && (
            <Kbd className="ml-1 h-4 px-1 text-[10px] opacity-60">
              {formatShortcutDisplay('mod+shift+f')}
            </Kbd>
          )}
        </button>
      </div>
    )
  }

  if (hideTitle) return <span className="sr-only" />

  return (
    <button
      type="button"
      onClick={handleClick}
      className="block truncate text-sm font-medium text-foreground/80 cursor-pointer"
    >
      {title}
    </button>
  )
}

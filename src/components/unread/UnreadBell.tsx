import { useMemo, useCallback } from 'react'
import { Kbd } from '@/components/ui/kbd'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useAllSessions } from '@/services/chat'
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

/**
 * Titlebar finished-session count. Pure trigger: the list lives in the unified
 * session picker (Finished tab). Click (or Cmd+Shift+F) opens that dialog; a
 * single unread jumps straight to that session.
 */
export function UnreadBell() {
  const isMobile = useIsMobile()
  const showDesktopKeyboardAffordances = isNativeApp() && !isMobile
  const unreadCount = useUnreadCount()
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

  if (unreadCount <= 0) return null

  const label = `${unreadCount} finished ${unreadCount === 1 ? 'session' : 'sessions'}`

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={handleClick}
          aria-label={label}
          className="flex h-6 min-w-6 items-center justify-center rounded-none px-1 text-xs font-medium text-yellow-400 cursor-pointer"
        >
          {unreadCount}
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {showDesktopKeyboardAffordances && (
          <Kbd className="ml-1 h-4 px-1 text-[10px] opacity-60">
            {formatShortcutDisplay('mod+shift+f')}
          </Kbd>
        )}
      </TooltipContent>
    </Tooltip>
  )
}

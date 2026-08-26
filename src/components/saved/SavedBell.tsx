import { useMemo, useCallback } from 'react'
import { Bookmark } from 'lucide-react'
import { Kbd } from '@/components/ui/kbd'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useAllSessions } from '@/services/chat'
import { useUIStore } from '@/store/ui-store'
import { useSavedCount } from './useSavedCount'
import { formatShortcutDisplay } from '@/types/keybindings'
import { useIsMobile } from '@/hooks/use-mobile'
import { isNativeApp } from '@/lib/environment'
import {
  type SessionListItem,
  isSaved,
  navigateToSession,
} from '@/lib/session-utils'

/**
 * Titlebar saved-session count. Pure trigger: the list lives in the unified
 * session picker (Saved tab). Click (or Cmd+Alt+B) opens that dialog; a
 * single saved session jumps straight to it. Hidden when nothing is saved.
 * See .strajk/customizations/xx-saved-sessions.md.
 */
export function SavedBell() {
  const isMobile = useIsMobile()
  const showDesktopKeyboardAffordances = isNativeApp() && !isMobile
  const savedCount = useSavedCount()
  const { data: allSessions } = useAllSessions(true)

  const savedItems = useMemo((): SessionListItem[] => {
    if (!allSessions) return []
    const items: SessionListItem[] = []
    for (const entry of allSessions.entries) {
      for (const session of entry.sessions) {
        if (!isSaved(session)) continue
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
    const only = savedItems.length === 1 ? savedItems[0] : undefined
    if (only) {
      navigateToSession(only)
      return
    }
    useUIStore.getState().setSessionPickerMode('saved')
    useUIStore.getState().setSessionHistoryOpen(true)
  }, [savedItems])

  if (savedCount <= 0) return null

  const label = `${savedCount} saved ${savedCount === 1 ? 'session' : 'sessions'}`

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={handleClick}
          aria-label={label}
          className="flex h-6 min-w-6 items-center justify-center gap-0.5 rounded-none px-1 text-xs font-medium text-blue-400 cursor-pointer"
        >
          <Bookmark className="h-3 w-3 fill-current" aria-hidden />
          {savedCount}
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {showDesktopKeyboardAffordances && (
          <Kbd className="ml-1 h-4 px-1 text-[10px] opacity-60">
            {formatShortcutDisplay('mod+alt+b')}
          </Kbd>
        )}
      </TooltipContent>
    </Tooltip>
  )
}

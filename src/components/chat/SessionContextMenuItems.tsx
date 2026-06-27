import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  Bell,
  BellOff,
  Eye,
  EyeOff,
  FileText,
  PanelTopOpen,
  Pencil,
  RefreshCw,
  Sparkles,
  Tag,
  Terminal,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { copyToClipboard } from '@/lib/clipboard'
import { isNativeApp } from '@/lib/environment'
import { openDetachedSessionWindow } from '@/lib/detached-session-window'
import { isActionable, isUnread } from '@/lib/session-utils'
import { setSessionUnreadState } from '@/services/session-read-state'
import { canReconnectSession, reconnectNativeCliSession } from '@/services/chat'
import { useChatStore } from '@/store/chat-store'
import {
  ContextMenuItem,
  ContextMenuSeparator,
} from '@/components/ui/context-menu'
import {
  getResumeCommand,
  type SessionCardData,
} from '@/components/chat/session-card-utils'

interface SessionContextMenuItemsProps {
  card: SessionCardData
  worktreeId: string
  /** Worktree filesystem path — enables Copy Resume Command and Detach Session. */
  worktreePath?: string
  /** Project name — becomes the detached window title (optional metadata). */
  projectName?: string
  onRename: () => void
  onLabelToggle: () => void
  onArchive: () => void
  onDelete: () => void
}

/**
 * Unified set of per-session actions shared by every place that shows a session
 * context menu (the sidebar session rows and the chat header session tabs). Both
 * surfaces point at the same session, so their actions must match — keeping the
 * item list in one component is what guarantees that.
 *
 * Call-site-specific mechanics (rename, label, archive, delete) come in as
 * callbacks because the two surfaces wire them differently (event dispatch vs.
 * local rename state, prop callbacks vs. hook handlers). Everything else is
 * self-contained here because it only touches global stores/services.
 *
 * Renders the menu items only — each call site supplies its own
 * <ContextMenu>/<ContextMenuTrigger>/<ContextMenuContent> wrapper.
 */
export function SessionContextMenuItems({
  card,
  worktreeId,
  worktreePath,
  projectName,
  onRename,
  onLabelToggle,
  onArchive,
  onDelete,
}: SessionContextMenuItemsProps) {
  const { session, status, label } = card
  const queryClient = useQueryClient()
  const sessionIsUnread = isUnread(session)
  const sessionCanBeUnread = isActionable(session)
  // Upstream rewrote recap to render inline from `## Recap` message sections, so
  // the Recap item is always enabled; the open-recap handler sends an on-demand
  // recap-request prompt to the active session.
  const hasPlan = !!(card.planFilePath || card.planContent)
  // Resume command prepends `cd <worktree-path>` so it works from any cwd.
  const resumeCommand = getResumeCommand(session, worktreePath)

  const handleToggleUnread = useCallback(async () => {
    if (!sessionCanBeUnread) return

    const markUnread = !sessionIsUnread

    try {
      await setSessionUnreadState(
        queryClient,
        worktreeId,
        session.id,
        markUnread
      )
      toast.success(markUnread ? 'Marked unread' : 'Marked read')
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      toast.error(
        markUnread ? 'Failed to mark unread' : 'Failed to mark read',
        {
          description: message,
        }
      )
    }
  }, [queryClient, session.id, sessionCanBeUnread, sessionIsUnread, worktreeId])

  const handleToggleReview = useCallback(() => {
    const { reviewingSessions, setSessionReviewing } = useChatStore.getState()
    const isReviewing =
      reviewingSessions[session.id] || !!session.review_results
    setSessionReviewing(session.id, !isReviewing)
  }, [session.id, session.review_results])

  const handleRecap = useCallback(() => {
    useChatStore.getState().setActiveSession(worktreeId, session.id)
    requestAnimationFrame(() => {
      window.dispatchEvent(new CustomEvent('open-recap'))
    })
  }, [worktreeId, session.id])

  const handlePlan = useCallback(() => {
    useChatStore.getState().setActiveSession(worktreeId, session.id)
    requestAnimationFrame(() => {
      window.dispatchEvent(new CustomEvent('open-plan'))
    })
  }, [worktreeId, session.id])

  const handleDetach = useCallback(async () => {
    if (!worktreePath) return
    try {
      await openDetachedSessionWindow({
        sessionId: session.id,
        worktreeId,
        worktreePath,
        projectName,
        sessionName: session.name,
      })
    } catch (error) {
      toast.error(`Failed to detach session: ${error}`)
    }
  }, [session.id, session.name, worktreeId, worktreePath, projectName])

  return (
    <>
      <ContextMenuItem onSelect={onRename}>
        <Pencil className="mr-2 h-4 w-4" />
        Rename
      </ContextMenuItem>
      <ContextMenuItem onSelect={onLabelToggle}>
        <Tag className="mr-2 h-4 w-4" />
        {label ? 'Remove Label' : 'Add Label'}
      </ContextMenuItem>
      <ContextMenuItem onSelect={handleToggleReview}>
        {status === 'review' ? (
          <>
            <EyeOff className="mr-2 h-4 w-4" />
            Mark as Idle
          </>
        ) : (
          <>
            <Eye className="mr-2 h-4 w-4" />
            Mark for Review
          </>
        )}
      </ContextMenuItem>
      {sessionCanBeUnread && (
        <ContextMenuItem onSelect={handleToggleUnread}>
          {sessionIsUnread ? (
            <>
              <BellOff className="mr-2 h-4 w-4" />
              Mark as Read
            </>
          ) : (
            <>
              <Bell className="mr-2 h-4 w-4" />
              Mark as Unread
            </>
          )}
        </ContextMenuItem>
      )}
      {isNativeApp() && worktreePath && (
        <ContextMenuItem onSelect={() => void handleDetach()}>
          <PanelTopOpen className="mr-2 h-4 w-4" />
          Detach Session
        </ContextMenuItem>
      )}
      {resumeCommand && (
        <ContextMenuItem
          onSelect={() => {
            void copyToClipboard(resumeCommand)
              .then(() => toast.success('Resume command copied'))
              .catch(() => toast.error('Failed to copy resume command'))
          }}
        >
          <Terminal className="mr-2 h-4 w-4" />
          Copy Resume Command
        </ContextMenuItem>
      )}
      {canReconnectSession(session) && (
        <ContextMenuItem
          onSelect={() => void reconnectNativeCliSession(session, worktreeId)}
        >
          <RefreshCw className="mr-2 h-4 w-4" />
          Reconnect
        </ContextMenuItem>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={handleRecap}>
        <Sparkles className="mr-2 h-4 w-4" />
        Recap
      </ContextMenuItem>
      <ContextMenuItem disabled={!hasPlan} onSelect={handlePlan}>
        <FileText className="mr-2 h-4 w-4" />
        Plan
      </ContextMenuItem>
      <ContextMenuItem onSelect={onArchive}>
        <Archive className="mr-2 h-4 w-4" />
        Archive Session
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem variant="destructive" onSelect={onDelete}>
        <Trash2 className="mr-2 h-4 w-4" />
        Delete Session
      </ContextMenuItem>
    </>
  )
}

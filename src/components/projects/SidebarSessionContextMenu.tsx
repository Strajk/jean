import { type ReactNode, useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  Bell,
  BellOff,
  Eye,
  EyeOff,
  FileText,
  Pencil,
  Sparkles,
  Tag,
  Terminal,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { copyToClipboard } from '@/lib/clipboard'
import { useChatStore } from '@/store/chat-store'
import { isActionable, isUnread } from '@/lib/session-utils'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import {
  getResumeCommand,
  type SessionCardData,
} from '@/components/chat/session-card-utils'
import { useWorktree } from '@/services/projects'
import { setSessionUnreadState } from '@/services/session-read-state'

interface SidebarSessionContextMenuProps {
  card: SessionCardData
  worktreeId: string
  onArchive: (sessionId: string) => void
  onDelete: (sessionId: string) => void
  onLabelOpen: (sessionId: string) => void
  onSessionSelect: (sessionId: string) => void
  children: ReactNode
}

export function SidebarSessionContextMenu({
  card,
  worktreeId,
  onArchive,
  onDelete,
  onLabelOpen,
  onSessionSelect,
  children,
}: SidebarSessionContextMenuProps) {
  const { session, status, label } = card
  const queryClient = useQueryClient()
  const sessionIsUnread = isUnread(session)
  const sessionCanBeUnread = isActionable(session)
  // Upstream rewrote the recap system to render inline from `## Recap` sections in messages;
  // the old `card.hasRecap` flag no longer exists. Leave the menu item enabled — the recap
  // handler will gracefully no-op (or open the empty recap UI) when there's nothing to show.
  const hasRecap = true
  const hasPlan = !!(card.planFilePath || card.planContent)
  // Resume command prepends `cd <worktree-path>` so it works from any cwd.
  const { data: worktree } = useWorktree(worktreeId)
  const resumeCommand = getResumeCommand(session, worktree?.path)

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

  const handleRename = useCallback(() => {
    onSessionSelect(session.id)
    setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('command:rename-session', {
          detail: { sessionId: session.id },
        })
      )
    }, 150)
  }, [session.id, onSessionSelect])

  const handleToggleReview = useCallback(() => {
    const { reviewingSessions, setSessionReviewing } =
      useChatStore.getState()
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

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-64">
        <ContextMenuItem onSelect={handleRename}>
          <Pencil className="mr-2 h-4 w-4" />
          Rename
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => onLabelOpen(session.id)}>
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
        <ContextMenuSeparator />
        <ContextMenuItem disabled={!hasRecap} onSelect={handleRecap}>
          <Sparkles className="mr-2 h-4 w-4" />
          Recap
        </ContextMenuItem>
        <ContextMenuItem disabled={!hasPlan} onSelect={handlePlan}>
          <FileText className="mr-2 h-4 w-4" />
          Plan
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => onArchive(session.id)}>
          <Archive className="mr-2 h-4 w-4" />
          Archive Session
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          variant="destructive"
          onSelect={() => onDelete(session.id)}
        >
          <Trash2 className="mr-2 h-4 w-4" />
          Delete Session
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  Bell,
  BellOff,
  FileText,
  PanelTopOpen,
  Pencil,
  Play,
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
import { resolveBackendCliPath } from '@/services/cli-binary'
import {
  canReconnectSession,
  reconnectNativeCliSession,
  useCreateSession,
} from '@/services/chat'
import { useChatStore } from '@/store/chat-store'
import {
  ContextMenuItem,
  ContextMenuSeparator,
} from '@/components/ui/context-menu'
import { SessionStatusMenu } from './SessionStatusMenu'
import {
  buildNativeClientSessionInput,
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
  const { session, label } = card
  const queryClient = useQueryClient()
  const sessionIsUnread = isUnread(session)
  const sessionCanBeUnread = isActionable(session)
  // [strajk-fork] On-demand recap is always available; the open-recap handler
  // generates a SessionDigest and surfaces it via the recap banner (chat) or
  // dialog (canvas). See xx-recap-banner.md.
  const hasPlan = !!(card.planFilePath || card.planContent)
  // Resume command prepends `cd <worktree-path>` so it works from any cwd.
  const resumeCommand = getResumeCommand(session, worktreePath)
  const createSession = useCreateSession()

  // [strajk-fork] Ported from upstream's SessionChatModal context menu, which
  // this shared component replaced (see xx-session-surfaces.md). Keeping it here
  // means both the header tabs and the sidebar get the action, instead of it
  // disappearing from the fork when the menu was unified.
  const handleOpenInNativeClient = useCallback(() => {
    void (async () => {
      // Prefer Jean-managed / resolved absolute path so bare names like
      // `grok` work when the CLI is not on PATH (default jean install).
      const resolvedCommand = await resolveBackendCliPath(session.backend)
      const input = buildNativeClientSessionInput(
        session,
        worktreeId,
        worktreePath ?? '',
        { resolvedCommand }
      )
      if (!input) {
        toast.error('No native resume command is available for this session')
        return
      }

      createSession.mutate(input, {
        onSuccess: nativeSession => {
          useChatStore
            .getState()
            .setSelectedBackend(nativeSession.id, input.backend)
          void reconnectNativeCliSession(nativeSession, worktreeId, {
            openModal: false,
            showToast: false,
          }).then(() => toast.success('Opened in native client'))
        },
      })
    })()
  }, [createSession, session, worktreeId, worktreePath])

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
      <SessionStatusMenu
        statusOverride={card.statusOverride}
        automaticStatus={card.automaticStatus}
        onSetStatusOverride={next =>
          useChatStore.getState().setSessionStatusOverride(session.id, next)
        }
      />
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
          disabled={createSession.isPending}
          onSelect={() => handleOpenInNativeClient()}
        >
          <Play className="mr-2 h-4 w-4" />
          Open in Native Client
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

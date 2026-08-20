import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  Bell,
  BellOff,
  Bookmark,
  BookmarkMinus,
  BookmarkPlus,
  Clock,
  Compass,
  Copy,
  FileText,
  GitBranch,
  Link,
  PanelTopOpen,
  Share2,
  Pencil,
  Play,
  RefreshCw,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { copyToClipboard } from '@/lib/clipboard'
import { canOpenInEditor, isNativeApp } from '@/lib/environment'
import { openProjectCronDefinition } from '@/lib/project-cron'
import { isClientMacOS } from '@/lib/platform'
import { logger } from '@/lib/logger'
import { invoke } from '@/lib/transport'
import { openDetachedSessionWindow } from '@/lib/detached-session-window'
import { isActionable, isSaved, isUnread } from '@/lib/session-utils'
import { setSessionUnreadState } from '@/services/session-read-state'
import { setSessionSavedState } from '@/services/session-saved-state'
import { resolveBackendCliPath } from '@/services/cli-binary'
import {
  canReconnectSession,
  chatQueryKeys,
  reconnectNativeCliSession,
  useCreateSession,
} from '@/services/chat'
import type { Session, WorktreeSessions } from '@/types/chat'
import { useChatStore } from '@/store/chat-store'
import { useUIStore } from '@/store/ui-store'
import { useSessionBookmarksStore } from '@/store/session-bookmarks-store'
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from '@/components/ui/context-menu'
import { SessionStatusMenu } from './SessionStatusMenu'
import {
  buildNativeClientSessionInput,
  getResumeCommand,
  getSessionDeepLink,
  type SessionCardData,
} from '@/components/chat/session-card-utils'
import { insertRestoredParentSession } from '@/components/chat/session-fork-order'

interface SessionContextMenuItemsProps {
  card: SessionCardData
  worktreeId: string
  /** Worktree filesystem path — enables Copy Resume Command and Detach Session. */
  worktreePath?: string
  /** Project repo path — used to jump cron sessions back to `.agents/crons.yaml`. */
  projectPath?: string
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
  projectPath,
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
  const sessionIsSaved = isSaved(session)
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

  // [strajk-fork] Save for later — see xx-saved-sessions.md. Saving also marks
  // the session read so it leaves the unread queue (that's the point of triage).
  const handleToggleSaved = useCallback(async () => {
    const save = !sessionIsSaved
    try {
      await setSessionSavedState(queryClient, worktreeId, session.id, save)
      toast.success(save ? 'Saved for later' : 'Removed from Saved')
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      toast.error(save ? 'Failed to save' : 'Failed to remove from Saved', {
        description: message,
      })
    }
  }, [queryClient, session.id, sessionIsSaved, worktreeId])

  const handleRecap = useCallback(() => {
    useChatStore.getState().setActiveSession(worktreeId, session.id)
    requestAnimationFrame(() => {
      window.dispatchEvent(new CustomEvent('open-recap'))
    })
  }, [worktreeId, session.id])

  // [strajk-fork] Steward: suggested next steps. See xx-steward.md.
  const handleSteward = useCallback(() => {
    useChatStore.getState().setActiveSession(worktreeId, session.id)
    requestAnimationFrame(() => {
      window.dispatchEvent(new CustomEvent('open-steward'))
    })
  }, [worktreeId, session.id])

  const handlePlan = useCallback(() => {
    useChatStore.getState().setActiveSession(worktreeId, session.id)
    requestAnimationFrame(() => {
      window.dispatchEvent(new CustomEvent('open-plan'))
    })
  }, [worktreeId, session.id])

  const handleOpenOriginal = useCallback(() => {
    const parentId = session.forked_from_session_id
    if (!parentId) return

    const cached = queryClient.getQueryData<WorktreeSessions>(
      chatQueryKeys.sessions(worktreeId)
    )
    const parentVisible = cached?.sessions.some(s => s.id === parentId) ?? false

    const activate = () => {
      useChatStore.getState().setActiveSession(worktreeId, parentId)
    }

    if (parentVisible || !worktreePath) {
      activate()
      return
    }

    // Restore first and put the parent in the live cache *before* activating.
    // Otherwise resolveModalSessionId falls back to sessions[0] and the modal
    // writes that fallback into the store.
    void invoke<Session>('unarchive_session', {
      worktreeId,
      worktreePath,
      sessionId: parentId,
    })
      .then(restored => {
        const live: Session = { ...restored, archived_at: undefined }
        queryClient.setQueryData<WorktreeSessions>(
          chatQueryKeys.sessions(worktreeId),
          old =>
            old
              ? {
                  ...old,
                  sessions: insertRestoredParentSession(old.sessions, live),
                }
              : old
        )
        activate()
        queryClient.invalidateQueries({
          queryKey: chatQueryKeys.sessions(worktreeId),
        })
        queryClient.invalidateQueries({ queryKey: ['all-archived-sessions'] })
        queryClient.invalidateQueries({ queryKey: ['all-sessions'] })
      })
      .catch((error: unknown) => {
        logger.warn('Failed to restore original session', { error, parentId })
        toast.error('Could not restore original session', {
          description: error instanceof Error ? error.message : String(error),
        })
      })
  }, [queryClient, session.forked_from_session_id, worktreeId, worktreePath])

  // Which bookmark slot (if any) this session currently occupies. Subscribing
  // keeps the menu's checkmark / "Remove" state live. Primitive return value =
  // no needless re-renders.
  const currentBookmarkSlot = useSessionBookmarksStore(state => {
    for (const [key, id] of Object.entries(state.bookmarks)) {
      if (id === session.id) return Number(key)
    }
    return undefined
  })

  const handleAssignBookmark = useCallback(
    (slot: number) => {
      useSessionBookmarksStore.getState().assignBookmark(slot, session.id)
      toast.success(String(slot), {
        description: session.name || 'Session',
      })
    },
    [session.id, session.name]
  )

  const handleRemoveBookmark = useCallback(() => {
    if (currentBookmarkSlot === undefined) return
    useSessionBookmarksStore.getState().clearBookmark(currentBookmarkSlot)
    toast.success(`Cleared ${currentBookmarkSlot}`)
  }, [currentBookmarkSlot])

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
      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <Bookmark className="mr-2 h-4 w-4" />
          {currentBookmarkSlot !== undefined
            ? `Bookmark (${currentBookmarkSlot})`
            : 'Bookmark'}
        </ContextMenuSubTrigger>
        <ContextMenuSubContent>
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(slot => (
            <ContextMenuItem
              key={slot}
              onSelect={() => handleAssignBookmark(slot)}
            >
              <span className="mr-2 w-4 text-center tabular-nums">
                {currentBookmarkSlot === slot ? '✓' : slot}
              </span>
              Slot {slot}
              <span className="ml-auto text-xs text-muted-foreground">
                {isClientMacOS ? `⌥${slot}` : `Alt+${slot}`}
              </span>
            </ContextMenuItem>
          ))}
          {currentBookmarkSlot !== undefined && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem onSelect={handleRemoveBookmark}>
                <Trash2 className="mr-2 h-4 w-4" />
                Remove Bookmark
              </ContextMenuItem>
            </>
          )}
        </ContextMenuSubContent>
      </ContextMenuSub>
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
      <ContextMenuItem onSelect={handleToggleSaved}>
        {sessionIsSaved ? (
          <>
            <BookmarkMinus className="mr-2 h-4 w-4" />
            Remove from Saved
          </>
        ) : (
          <>
            <BookmarkPlus className="mr-2 h-4 w-4" />
            Save for Later
          </>
        )}
      </ContextMenuItem>
      {isNativeApp() && worktreePath && (
        <ContextMenuItem onSelect={() => void handleDetach()}>
          <PanelTopOpen className="mr-2 h-4 w-4" />
          Detach Session
        </ContextMenuItem>
      )}
      {/* [strajk-fork] Deep link — always available (uses Jean's session ID,
          not a backend resume ID). See xx-deep-links.md. */}
      <ContextMenuItem
        onSelect={() => {
          void copyToClipboard(getSessionDeepLink(session.id))
            .then(() => toast.success('Deep link copied'))
            .catch(() => toast.error('Failed to copy deep link'))
        }}
      >
        <Link className="mr-2 h-4 w-4" />
        Copy Deep Link
      </ContextMenuItem>
      <ContextMenuItem
        onSelect={() =>
          useUIStore.getState().setShareTranscriptSessionId(session.id)
        }
      >
        <Share2 className="mr-2 h-4 w-4" />
        Share Transcript…
      </ContextMenuItem>
      {/* Copy the raw Jean session ID (upstream #601). */}
      <ContextMenuItem
        onSelect={() => {
          void copyToClipboard(session.id)
            .then(() => toast.success('Session ID copied'))
            .catch(() => toast.error('Failed to copy session ID'))
        }}
      >
        <Copy className="mr-2 h-4 w-4" />
        Copy Session ID
      </ContextMenuItem>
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
          <Copy className="mr-2 h-4 w-4" />
          Native Resume Command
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
      <ContextMenuItem onSelect={handleSteward}>
        <Compass className="mr-2 h-4 w-4" />
        Steward
      </ContextMenuItem>
      <ContextMenuItem disabled={!hasPlan} onSelect={handlePlan}>
        <FileText className="mr-2 h-4 w-4" />
        Plan
      </ContextMenuItem>
      {session.source === 'cron' && canOpenInEditor() && (
        <ContextMenuItem
          onSelect={() =>
            void openProjectCronDefinition({
              projectPath,
              cronId: session.cron_id,
              source: session.source,
              sessionName: session.name,
            })
          }
        >
          <Clock className="mr-2 h-4 w-4" />
          Open Cron Definition
        </ContextMenuItem>
      )}
      {session.forked_from_session_id && (
        <ContextMenuItem onSelect={handleOpenOriginal}>
          <GitBranch className="mr-2 h-4 w-4" />
          Open original session
        </ContextMenuItem>
      )}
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

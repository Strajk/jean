import { useCallback, useState, useRef, useEffect, useMemo } from 'react'
import { StatusLegendTooltip } from '@/components/chat/StatusLegendTooltip'
import { StatusIndicator } from '@/components/ui/status-indicator'
import type {
  IndicatorStatus,
  IndicatorVariant,
} from '@/components/ui/status-indicator'
import {
  ArrowDown,
  ArrowDownUp,
  ArrowUp,
  ChevronDown,
  GitBranch,
  GitPullRequestArrow,
  PanelTopOpen,
  StickyNote,
} from 'lucide-react'
// [STRAJK FORK] Scratchpad indicator dots
import { useNonEmptyScratchpads } from '@/services/scratchpads'
import { cn } from '@/lib/utils'
import { dismissibleToast } from '@/lib/dismissible-toast'
import { openDetachedSessionWindow } from '@/lib/detached-session-window'
import { useDetachedSessionIds } from '@/lib/detached-session-state'
import { openExternal } from '@/lib/platform'
import { isBaseSession, type Worktree } from '@/types/projects'
import { useProjectsStore } from '@/store/projects-store'
import { useChatStore } from '@/store/chat-store'
import { useUIStore } from '@/store/ui-store'
import { useIsMobile } from '@/hooks/use-mobile'
import { pushNeedsRemotePicker, useRemotePicker } from '@/hooks/useRemotePicker'
import { TerminalStatusIndicator } from '@/hooks/useWorktreeTerminalStatus'
import { WorktreeContextMenu } from './WorktreeContextMenu'
import { useWorktreeMenuActions } from './useWorktreeMenuActions'
import { SidebarSessionContextMenu } from './SidebarSessionContextMenu'
import { CloseWorktreeDialog } from '@/components/chat/CloseWorktreeDialog'
import { useSessionArchive } from '@/components/chat/hooks/useSessionArchive'
import { LabelModal } from '@/components/chat/LabelModal'
import { SessionBookmarkIndicator } from '@/components/chat/SessionBookmarkIndicator'
import { SessionSavedIndicator } from '@/components/chat/SessionSavedIndicator'
import { SessionSourceIndicator } from '@/components/chat/SessionSourceIndicator'
import { middleClickClose } from '@/lib/middle-click'
import {
  decideWorktreeMiddleClose,
  decideSessionMiddleClose,
} from './worktree-close-decision'
import { useProjects, useRenameWorktree } from '@/services/projects'
import { useSessions } from '@/services/chat'
import { isAskUserQuestion, isPlanToolCall, type Session } from '@/types/chat'
import {
  computeSessionCardData,
  groupCardsByStatus,
  statusConfig,
  type SessionStatus,
} from '@/components/chat/session-card-utils'
import { sortSessionCardsByCreatedAtWithForks } from '@/components/chat/session-fork-order'
import {
  collapsedForkDisplayName,
  parentNameInList,
} from '@/components/chat/session-fork-title'
import { isSaved, isUnread } from '@/lib/session-utils'
import { useCanvasStoreState } from '@/components/chat/hooks/useCanvasStoreState'
import {
  useGitStatus,
  gitPush,
  fetchWorktreesStatus,
  triggerImmediateGitPoll,
  performGitPull,
  performGitSync,
} from '@/services/git-status'
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from '@/components/ui/tooltip'
import { usePreferences } from '@/services/preferences'
import { toast } from 'sonner'

interface WorktreeItemProps {
  worktree: Worktree
  projectId: string
  projectPath: string
  defaultBranch: string
}

export function WorktreeItem({
  worktree,
  projectId,
  projectPath,
  defaultBranch,
}: WorktreeItemProps) {
  const isMobile = useIsMobile()
  const selectedWorktreeId = useProjectsStore(state => state.selectedWorktreeId)
  const selectWorktree = useProjectsStore(state => state.selectWorktree)
  const selectProject = useProjectsStore(state => state.selectProject)
  const isExpanded = useProjectsStore(state =>
    state.expandedWorktreeIds.has(worktree.id)
  )
  const toggleWorktreeExpanded = useProjectsStore(
    state => state.toggleWorktreeExpanded
  )
  // Check if any session in this worktree is running (chat)
  const isChatRunning = useChatStore(state =>
    state.isWorktreeRunning(worktree.id)
  )
  const isQuestionAnswered = useChatStore(state => state.isQuestionAnswered)
  const sendingSessionKey = useChatStore(state => {
    const ids: string[] = []
    for (const [sessionId, isSending] of Object.entries(
      state.sendingSessionIds
    )) {
      if (isSending && state.sessionWorktreeMap[sessionId] === worktree.id) {
        ids.push(sessionId)
      }
    }
    return ids.sort().join('|')
  })
  // Check if worktree has a loading operation (commit, pr, review, merge, pull)
  const loadingOperation = useChatStore(
    state => state.worktreeLoadingOperations[worktree.id] ?? null
  )
  const isSelected = selectedWorktreeId === worktree.id
  const isBase = isBaseSession(worktree)
  // [STRAJK FORK] Scratchpad: dot next to sessions that have notes.
  const { data: sessionsWithScratchpad } = useNonEmptyScratchpads('session')
  const detachedSessionIds = useDetachedSessionIds()
  const { data: projects } = useProjects()
  const projectName = useMemo(() => {
    const storedName = projects?.find(project => project.id === projectId)?.name
    if (storedName) return storedName

    return projectPath.split(/[/\\]/).filter(Boolean).at(-1)
  }, [projectId, projectPath, projects])

  // Get git status for this worktree from event-driven cache
  // Note: useGitStatus reads from TanStack Query cache, no network requests
  // Data is populated via git:status-update events from the backend
  const { data: gitStatus } = useGitStatus(worktree.id)
  const behindCount =
    gitStatus?.behind_count ?? worktree.cached_behind_count ?? 0
  const unpushedCount =
    gitStatus?.unpushed_count ?? worktree.cached_unpushed_count ?? 0
  const pushCount = unpushedCount
  const pickRemoteOrRun = useRemotePicker(worktree.path)

  // Uncommitted changes (working directory)
  const uncommittedAdded =
    gitStatus?.uncommitted_added ?? worktree.cached_uncommitted_added ?? 0
  const uncommittedRemoved =
    gitStatus?.uncommitted_removed ?? worktree.cached_uncommitted_removed ?? 0
  const hasUncommitted = uncommittedAdded > 0 || uncommittedRemoved > 0

  // Fetch sessions to check for persisted unanswered questions
  const { data: sessionsData } = useSessions(worktree.id, worktree.path)

  // Canonical worktree actions — computed once here and passed to
  // WorktreeContextMenu so the hook isn't run twice per row. The middle-click
  // close reuses `handleArchiveOrClose` (same as the context menu).
  const menuActions = useWorktreeMenuActions({ worktree, projectId })
  const { handleArchiveOrClose } = menuActions

  // Confirmation dialog shared by middle-click close of a worktree or a
  // conversation — mirrors the canvas/session-tab "validation" flow. Stores the
  // intent (not a callback) so the action is derived in onConfirm.
  const [closeConfirm, setCloseConfirm] = useState<{
    mode: 'worktree' | 'session'
    sessionId?: string
  } | null>(null)

  // Check if any session has streaming AskUserQuestion waiting (blinks).
  // Return primitive booleans from the store selector so each sidebar row avoids
  // subscribing to the full activeToolCalls/sessionWorktreeMap objects.
  const isStreamingWaitingQuestion = useChatStore(state => {
    for (const [sessionId, toolCalls] of Object.entries(
      state.activeToolCalls
    )) {
      if (state.sessionWorktreeMap[sessionId] !== worktree.id) continue
      if (
        toolCalls.some(
          tc =>
            isAskUserQuestion(tc) && !state.isQuestionAnswered(sessionId, tc.id)
        )
      ) {
        return true
      }
    }
    return false
  })

  // Check if any session has streaming ExitPlanMode waiting (solid)
  const isStreamingWaitingPlan = useChatStore(state => {
    for (const [sessionId, toolCalls] of Object.entries(
      state.activeToolCalls
    )) {
      if (state.sessionWorktreeMap[sessionId] !== worktree.id) continue
      if (
        !(state.sendingSessionIds[sessionId] ?? false) &&
        toolCalls.some(
          tc =>
            isPlanToolCall(tc) && !state.isQuestionAnswered(sessionId, tc.id)
        )
      ) {
        return true
      }
    }
    return false
  })

  // Check if any session has unanswered AskUserQuestion in persisted messages (blinks)
  const hasPendingQuestion = useMemo(() => {
    const sessions = sessionsData?.sessions ?? []
    for (const session of sessions) {
      // Skip sessions that are currently streaming (handled by isStreamingWaitingQuestion)
      if (useChatStore.getState().sendingSessionIds[session.id]) continue

      // Find last assistant message by iterating from end (avoids array copy from .reverse())
      let lastAssistantMsg = null
      for (let i = session.messages.length - 1; i >= 0; i--) {
        if (session.messages[i]?.role === 'assistant') {
          lastAssistantMsg = session.messages[i]
          break
        }
      }
      if (
        lastAssistantMsg?.tool_calls?.some(
          tc => isAskUserQuestion(tc) && !isQuestionAnswered(session.id, tc.id)
        )
      ) {
        return true
      }
    }
    return false
  }, [
    sessionsData?.sessions,
    sendingSessionKey,
    isQuestionAnswered,
    useChatStore,
  ])

  // Check if any session has unanswered ExitPlanMode in persisted messages (solid)
  // Uses plan_approved / approved_plan_message_ids (matching session-card-utils.tsx)
  const hasPendingPlan = useMemo(() => {
    const sessions = sessionsData?.sessions ?? []
    for (const session of sessions) {
      // Skip sessions that are currently streaming (handled by isStreamingWaitingPlan)
      if (useChatStore.getState().sendingSessionIds[session.id]) continue

      const approvedPlanIds = new Set(session.approved_plan_message_ids ?? [])

      // Find last assistant message by iterating from end (avoids array copy from .reverse())
      for (let i = session.messages.length - 1; i >= 0; i--) {
        const msg = session.messages[i]
        if (msg?.role === 'assistant') {
          if (
            msg.tool_calls?.some(isPlanToolCall) &&
            !msg.plan_approved &&
            !approvedPlanIds.has(msg.id)
          ) {
            return true
          }
          break
        }
      }
    }
    return false
  }, [sessionsData?.sessions, sendingSessionKey, useChatStore])

  // Check if any session is explicitly waiting for user input
  const isExplicitlyWaiting = useChatStore(state => {
    for (const [sessionId, isWaiting] of Object.entries(
      state.waitingForInputSessionIds
    )) {
      if (isWaiting && state.sessionWorktreeMap[sessionId] === worktree.id) {
        return true
      }
    }
    return false
  })

  // Check for persisted waiting state from session metadata (fallback when messages not loaded)
  const hasPersistedWaitingQuestion = useMemo(() => {
    const sessions = sessionsData?.sessions ?? []
    return sessions.some(
      s => s.waiting_for_input && s.waiting_for_input_type === 'question'
    )
  }, [sessionsData?.sessions])

  const hasPersistedWaitingPlan = useMemo(() => {
    const sessions = sessionsData?.sessions ?? []
    return sessions.some(
      s => s.waiting_for_input && s.waiting_for_input_type === 'plan'
    )
  }, [sessionsData?.sessions])

  // Question waiting (blinks) vs plan waiting (solid)
  const isWaitingQuestion =
    isStreamingWaitingQuestion ||
    hasPendingQuestion ||
    isExplicitlyWaiting ||
    hasPersistedWaitingQuestion
  const isWaitingPlan =
    isStreamingWaitingPlan || hasPendingPlan || hasPersistedWaitingPlan

  // Check if any session in this worktree is in review state (done, needs user review)
  const isReviewing = useChatStore(state => {
    const sessions = sessionsData?.sessions ?? []
    for (const session of sessions) {
      if (state.reviewingSessions[session.id]) return true
    }
    return false
  })

  // Get execution mode for running session (yolo vs vibing/plan)
  const runningSessionExecutionMode = useChatStore(state => {
    for (const [sessionId, isSending] of Object.entries(
      state.sendingSessionIds
    )) {
      if (isSending && state.sessionWorktreeMap[sessionId] === worktree.id) {
        return (
          state.executingModes[sessionId] ??
          state.executionModes[sessionId] ??
          'plan'
        )
      }
    }
    return 'plan'
  })

  // Determine indicator status and variant for StatusIndicator component
  const { indicatorStatus, indicatorVariant } = useMemo((): {
    indicatorStatus: IndicatorStatus
    indicatorVariant?: IndicatorVariant
  } => {
    if (isWaitingQuestion || isWaitingPlan) {
      return { indicatorStatus: 'waiting' }
    }
    if (isChatRunning) {
      return {
        indicatorStatus: 'running',
        indicatorVariant:
          runningSessionExecutionMode === 'yolo' ? 'destructive' : 'default',
      }
    }
    if (loadingOperation) {
      return { indicatorStatus: 'running', indicatorVariant: 'loading' }
    }
    if (isReviewing) {
      return { indicatorStatus: 'review' }
    }
    return { indicatorStatus: 'idle' }
  }, [
    isWaitingQuestion,
    isWaitingPlan,
    isChatRunning,
    runningSessionExecutionMode,
    loadingOperation,
    isReviewing,
  ])

  // The summary dot aggregates the worktree's sessions, so derive a best-effort
  // SessionStatus to highlight in the legend. A "loading" operation isn't a
  // session lifecycle state, so nothing is highlighted in that case.
  const summaryStatus = useMemo((): SessionStatus | undefined => {
    if (indicatorStatus === 'waiting') return 'waiting'
    if (indicatorStatus === 'running') {
      if (indicatorVariant === 'destructive') return 'yoloing'
      if (indicatorVariant === 'loading') return undefined
      return runningSessionExecutionMode === 'build' ? 'vibing' : 'planning'
    }
    if (indicatorStatus === 'review') return 'review'
    if (indicatorStatus === 'idle') return 'idle'
    return undefined
  }, [indicatorStatus, indicatorVariant, runningSessionExecutionMode])

  // Active session for this worktree (reactive subscription)
  const activeSessionId = useChatStore(
    state => state.activeSessionIds[worktree.id]
  )

  const storeState = useCanvasStoreState()

  const { data: preferences } = usePreferences()
  const groupByStatus = preferences?.sidebar_group_by_status ?? true

  // Delete/archive a single conversation (session) respecting removal_behavior.
  const { handleArchiveSession, handleDeleteSession } = useSessionArchive({
    worktreeId: worktree.id,
    worktreePath: worktree.path,
    removalBehavior: preferences?.removal_behavior,
  })

  // Card data is only rendered by the expanded session list, so skip the
  // O(sessions × messages) computation entirely for collapsed rows. Both the
  // grouped and flat views derive from this single memo.
  const allCards = useMemo(() => {
    if (!isExpanded) return []
    const sessions = sessionsData?.sessions ?? []
    return sessions.map(s => computeSessionCardData(s, storeState))
  }, [isExpanded, sessionsData?.sessions, storeState])

  const sessionGroups = useMemo(() => {
    if (!isExpanded || !groupByStatus) return []
    return groupCardsByStatus(allCards)
  }, [isExpanded, groupByStatus, allCards])

  // Flat chronological list (oldest first), with forks clustered after parent
  // so a just-created fork doesn't jump to the bottom. See session-fork-order.
  const flatCards = useMemo(() => {
    if (!isExpanded || groupByStatus) return []
    return sortSessionCardsByCreatedAtWithForks(allCards)
  }, [isExpanded, groupByStatus, allCards])

  const handleChevronClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      toggleWorktreeExpanded(worktree.id)
    },
    [worktree.id, toggleWorktreeExpanded]
  )

  const handleSessionSelect = useCallback(
    (sessionId: string) => {
      selectProject(projectId)
      selectWorktree(worktree.id)
      // Clear active worktree so MainWindowContent renders ProjectCanvasView
      // (which hosts SessionChatModal with topbar + session tabs)
      useChatStore.getState().clearActiveWorktree()
      useChatStore.getState().setActiveSession(worktree.id, sessionId)
      // Open session modal in ProjectCanvasView
      setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent('open-session-modal', {
            detail: {
              sessionId,
              worktreeId: worktree.id,
              worktreePath: worktree.path,
            },
          })
        )
      }, 50)
    },
    [projectId, worktree.id, worktree.path, selectProject, selectWorktree]
  )

  const handleDetachedSessionSelect = useCallback(
    async (session: Session) => {
      try {
        await openDetachedSessionWindow({
          sessionId: session.id,
          worktreeId: worktree.id,
          worktreePath: worktree.path,
          projectName,
          sessionName: session.name,
        })
      } catch (error) {
        toast.error(`Failed to detach session: ${error}`)
      }
    },
    [projectName, worktree.id, worktree.path]
  )

  const handleSessionRowClick = useCallback(
    (e: React.MouseEvent, session: Session) => {
      e.stopPropagation()

      if (e.shiftKey) {
        e.preventDefault()
        void handleDetachedSessionSelect(session)
        return
      }

      handleSessionSelect(session.id)
    },
    [handleDetachedSessionSelect, handleSessionSelect]
  )

  // Label modal state for sidebar session context menu
  const [labelModalOpen, setLabelModalOpen] = useState(false)
  const [labelTargetSessionId, setLabelTargetSessionId] = useState<
    string | null
  >(null)
  const labelTargetCard = useMemo(
    () => allCards.find(c => c.session.id === labelTargetSessionId),
    [allCards, labelTargetSessionId]
  )

  // Inline editing state
  const [isEditing, setIsEditing] = useState(false)
  const [editValue, setEditValue] = useState(worktree.name)
  const inputRef = useRef<HTMLInputElement>(null)
  const renameWorktree = useRenameWorktree()

  // Focus input when entering edit mode
  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [isEditing])

  // Listen for command:rename-worktree event from command palette
  useEffect(() => {
    const handleRenameWorktreeCommand = (
      e: CustomEvent<{ worktreeId: string }>
    ) => {
      if (e.detail.worktreeId === worktree.id) {
        setEditValue(worktree.name)
        setIsEditing(true)
      }
    }

    window.addEventListener(
      'command:rename-worktree',
      handleRenameWorktreeCommand as EventListener
    )
    return () =>
      window.removeEventListener(
        'command:rename-worktree',
        handleRenameWorktreeCommand as EventListener
      )
  }, [worktree.id, worktree.name])

  const handleClick = useCallback(() => {
    selectProject(projectId)
    selectWorktree(worktree.id)
    // Clear active worktree so MainWindowContent renders ProjectCanvasView
    // (which hosts SessionChatModal with topbar + session tabs)
    useChatStore.getState().clearActiveWorktree()

    // Open session modal with the first active session
    const sessions = sessionsData?.sessions ?? []
    const activeSessions = sessions.filter(s => !s.archived_at)
    const activeSessionId =
      useChatStore.getState().activeSessionIds[worktree.id]
    const targetSessionId = activeSessionId ?? activeSessions[0]?.id
    if (targetSessionId) {
      useChatStore.getState().setActiveSession(worktree.id, targetSessionId)
    }
    // Always open modal — SessionChatModal fetches sessions independently
    // and falls back to first available session when no activeSessionId is set
    setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('open-session-modal', {
          detail: {
            sessionId: targetSessionId ?? '',
            worktreeId: worktree.id,
            worktreePath: worktree.path,
          },
        })
      )
    }, 50)

    // Close sidebar on mobile after navigation
    if (isMobile) {
      useUIStore.getState().setLeftSidebarVisible(false)
    }
  }, [
    isMobile,
    projectId,
    worktree.id,
    worktree.path,
    sessionsData?.sessions,
    selectProject,
    selectWorktree,
  ])

  // Middle-click closes the worktree, mirroring the canvas/session-tab close —
  // including the confirmation dialog when `confirm_session_close` is enabled.
  const handleWorktreeMiddleClose = useCallback(() => {
    if (
      decideWorktreeMiddleClose(preferences?.confirm_session_close) ===
      'confirm'
    ) {
      setCloseConfirm({ mode: 'worktree' })
    } else {
      handleArchiveOrClose()
    }
  }, [preferences?.confirm_session_close, handleArchiveOrClose])

  // Middle-click on a conversation row deletes it, mirroring the session-tab
  // middle-click: validate only when removing the last session of the worktree.
  const handleSessionMiddleClose = useCallback(
    (session: Session) => {
      // The row is rendered from sessionsData, so the count is reliable here.
      const activeSessionCount = (sessionsData?.sessions ?? []).filter(
        s => !s.archived_at
      ).length
      const decision = decideSessionMiddleClose({
        activeSessionCount,
        sessionIsEmpty: !session.message_count,
        confirmSessionClose: preferences?.confirm_session_close,
      })
      if (decision === 'confirm') {
        setCloseConfirm({ mode: 'session', sessionId: session.id })
      } else {
        handleDeleteSession(session.id)
      }
    },
    [
      sessionsData?.sessions,
      handleDeleteSession,
      preferences?.confirm_session_close,
    ]
  )

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      setEditValue(worktree.name)
      setIsEditing(true)
    },
    [worktree.name]
  )

  const handleSubmit = useCallback(() => {
    const trimmedValue = editValue.trim()
    if (trimmedValue && trimmedValue !== worktree.name) {
      renameWorktree.mutate({
        worktreeId: worktree.id,
        projectId,
        newName: trimmedValue,
      })
    }
    setIsEditing(false)
  }, [editValue, worktree.id, worktree.name, projectId, renameWorktree])

  const handleCancel = useCallback(() => {
    setEditValue(worktree.name)
    setIsEditing(false)
  }, [worktree.name])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        handleSubmit()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        handleCancel()
      } else if (
        e.key === ' ' ||
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)
      ) {
        // Prevent space/arrows from triggering parent handlers or canvas navigation
        e.stopPropagation()
      }
    },
    [handleSubmit, handleCancel]
  )

  const handleBlur = useCallback(() => {
    handleSubmit()
  }, [handleSubmit])

  const handlePull = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation()
      await performGitPull({
        worktreeId: worktree.id,
        worktreePath: worktree.path,
        baseBranch: worktree.base_branch ?? defaultBranch,
        projectId,
        remote: worktree.base_remote,
        onMergeConflict: () => {
          selectWorktree(worktree.id)
          setTimeout(() => {
            window.dispatchEvent(
              new CustomEvent('magic-command', {
                detail: { command: 'resolve-conflicts' },
              })
            )
          }, 100)
        },
      })
    },
    [
      worktree.id,
      worktree.path,
      worktree.base_branch,
      worktree.base_remote,
      defaultBranch,
      projectId,
      selectWorktree,
    ]
  )

  const handlePush = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()

      const runPush = async (remote?: string) => {
        const opToast = dismissibleToast.loading('Pushing changes...')
        try {
          const result = await gitPush(
            worktree.path,
            worktree.pr_number,
            remote
          )
          triggerImmediateGitPoll()
          fetchWorktreesStatus(projectId)
          if (result.permissionDenied) {
            opToast.error('Push failed', {
              duration: Infinity,
              description:
                result.output.trim() || 'The remote rejected the push.',
            })
          } else if (result.fellBack) {
            opToast.warning(
              'Could not push to PR branch, pushed to new branch instead'
            )
          } else {
            opToast.success('Changes pushed')
          }
        } catch (error) {
          opToast.error(`Push failed: ${error}`)
        }
      }

      if (pushNeedsRemotePicker(worktree.pr_number)) {
        pickRemoteOrRun(runPush)
      } else {
        runPush()
      }
    },
    [pickRemoteOrRun, worktree.path, worktree.pr_number, projectId]
  )

  const gitSyncButton = preferences?.git_sync_button ?? false

  const handleSync = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()

      const runSync = async (remote?: string) => {
        await performGitSync({
          needsPull: behindCount > 0,
          needsPush: pushCount > 0,
          pull: {
            worktreeId: worktree.id,
            worktreePath: worktree.path,
            baseBranch: worktree.base_branch ?? defaultBranch,
            projectId,
            remote: worktree.base_remote,
            onMergeConflict: () => {
              selectWorktree(worktree.id)
              setTimeout(() => {
                window.dispatchEvent(
                  new CustomEvent('magic-command', {
                    detail: { command: 'resolve-conflicts' },
                  })
                )
              }, 100)
            },
          },
          prNumber: worktree.pr_number,
          pushRemote: remote,
        })
      }

      if (pushCount > 0 && pushNeedsRemotePicker(worktree.pr_number)) {
        pickRemoteOrRun(runSync)
      } else {
        void runSync()
      }
    },
    [
      behindCount,
      pushCount,
      worktree.id,
      worktree.path,
      worktree.base_branch,
      worktree.base_remote,
      worktree.pr_number,
      defaultBranch,
      projectId,
      selectWorktree,
      pickRemoteOrRun,
    ]
  )

  return (
    <>
      <div>
        <WorktreeContextMenu actions={menuActions}>
          <div
            role="button"
            tabIndex={0}
            className={cn(
              'group relative flex cursor-pointer items-center gap-1.5 py-1 pr-2 overflow-hidden transition-colors duration-150',
              'pl-3',
              isSelected
                ? 'bg-primary/10 text-foreground before:absolute before:left-0 before:top-0 before:h-full before:w-[3px] before:bg-primary'
                : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
            )}
            onClick={handleClick}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                handleClick()
              }
            }}
            {...middleClickClose(handleWorktreeMiddleClose)}
            onDoubleClick={handleDoubleClick}
          >
            {/* Chat status indicator (spinner/dot) */}
            <StatusLegendTooltip
              status={indicatorStatus}
              variant={indicatorVariant}
              current={summaryStatus}
              className="h-2 w-2"
            />

            {/* Terminal running/failed indicator */}
            <TerminalStatusIndicator worktreeId={worktree.id} />

            {/* Workspace name - editable on double-click */}
            {isEditing ? (
              <input
                ref={inputRef}
                type="text"
                aria-label="Worktree name"
                value={editValue}
                onChange={e => setEditValue(e.target.value)}
                onKeyDown={handleKeyDown}
                onBlur={handleBlur}
                onClick={e => e.stopPropagation()}
                className="flex-1 bg-transparent text-base outline-none ring-1 ring-ring rounded px-1 md:text-sm"
              />
            ) : (
              <span
                className={cn(
                  'flex flex-1 items-center gap-0.5 truncate text-xs',
                  isBase && 'font-medium'
                )}
              >
                <span className="truncate">{worktree.name}</span>
                {/* Chevron for expand/collapse sessions.
                    Mobile has no hover, so the hover-reveal would leave the
                    chevron permanently invisible — keep it visible there
                    (mirrors the project-level chevron in ProjectTreeItem). */}
                <button
                  type="button"
                  aria-label={
                    isExpanded ? 'Collapse sessions' : 'Expand sessions'
                  }
                  className={cn(
                    'flex size-4 shrink-0 items-center justify-center rounded transition-opacity hover:!opacity-100 hover:bg-accent-foreground/10',
                    isMobile ? 'opacity-70' : 'opacity-0 group-hover:opacity-50'
                  )}
                  onClick={handleChevronClick}
                >
                  <ChevronDown
                    className={cn(
                      'size-3 transition-transform',
                      isExpanded && 'rotate-180'
                    )}
                  />
                </button>
                {/* Show branch name when different from displayed name, and/or PR badge */}
                {(() => {
                  const displayBranch =
                    gitStatus?.current_branch ?? worktree.branch
                  return displayBranch !== worktree.name ||
                    worktree.pr_number ? (
                    <span className="ml-0.5 inline-flex max-w-[80px] items-center gap-0.5 truncate text-xs text-muted-foreground">
                      {displayBranch !== worktree.name && (
                        <>
                          <GitBranch className="h-2.5 w-2.5" />
                          {displayBranch}
                        </>
                      )}
                      {worktree.pr_number && (
                        <>
                          {displayBranch !== worktree.name && (
                            <span className="text-border">·</span>
                          )}
                          <span
                            className="inline-flex items-center gap-0.5 cursor-pointer hover:text-foreground transition-colors"
                            onClick={e => {
                              e.stopPropagation()
                              if (worktree.pr_url) openExternal(worktree.pr_url)
                            }}
                          >
                            <GitPullRequestArrow className="h-2.5 w-2.5" />#
                            {worktree.pr_number}
                          </span>
                        </>
                      )}
                    </span>
                  ) : null
                })()}
              </span>
            )}

            {/* Sync / Pull / Push badges */}
            {gitSyncButton && (behindCount > 0 || pushCount > 0) ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={handleSync}
                    className="shrink-0 text-[11px] font-medium text-violet-500 transition-opacity hover:opacity-70"
                  >
                    <span className="flex items-center gap-0.5">
                      <ArrowDownUp className="h-3 w-3" />
                      {behindCount > 0 && pushCount > 0
                        ? `${behindCount}/${pushCount}`
                        : behindCount > 0
                          ? behindCount
                          : pushCount}
                    </span>
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  {(() => {
                    const parts: string[] = []
                    if (behindCount > 0) {
                      parts.push(
                        `pull ${behindCount} commit${behindCount > 1 ? 's' : ''}`
                      )
                    }
                    if (pushCount > 0) {
                      parts.push(
                        `push ${pushCount} commit${pushCount > 1 ? 's' : ''}`
                      )
                    }
                    return `Sync: ${parts.join(', ')}`
                  })()}
                </TooltipContent>
              </Tooltip>
            ) : (
              <>
                {behindCount > 0 && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={handlePull}
                        className="shrink-0 text-[11px] font-medium text-primary transition-opacity hover:opacity-70"
                      >
                        <span className="flex items-center gap-0.5">
                          <ArrowDown className="h-3 w-3" />
                          {behindCount}
                        </span>
                      </button>
                    </TooltipTrigger>
                    <TooltipContent className="max-w-80">
                      <p>{`Merge ${behindCount} new commit${behindCount > 1 ? 's' : ''} from origin/${defaultBranch}`}</p>
                      {gitStatus?.incoming_commits &&
                        gitStatus?.incoming_commits.length > 0 && (
                          <ul className="mt-1 space-y-0.5 border-t border-border/50 pt-1">
                            {gitStatus?.incoming_commits.map(
                              (c: { hash: string; message: string }) => (
                                <li
                                  key={c.hash}
                                  className="flex gap-1.5 text-[11px] leading-tight"
                                >
                                  <code className="shrink-0 text-muted-foreground">
                                    {c.hash}
                                  </code>
                                  <span className="truncate">{c.message}</span>
                                </li>
                              )
                            )}
                            {behindCount >
                              gitStatus?.incoming_commits.length && (
                              <li className="text-[11px] text-muted-foreground">
                                ...and{' '}
                                {behindCount -
                                  gitStatus?.incoming_commits.length}{' '}
                                more
                              </li>
                            )}
                          </ul>
                        )}
                    </TooltipContent>
                  </Tooltip>
                )}

                {pushCount > 0 && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={handlePush}
                        className="shrink-0 text-[11px] font-medium text-orange-500 transition-opacity hover:opacity-70"
                      >
                        <span className="flex items-center gap-0.5">
                          <ArrowUp className="h-3 w-3" />
                          {pushCount}
                        </span>
                      </button>
                    </TooltipTrigger>
                    <TooltipContent className="max-w-80">
                      <p>{`Push ${pushCount} commit${pushCount > 1 ? 's' : ''} to remote`}</p>
                      {gitStatus?.unpushed_commits &&
                        gitStatus?.unpushed_commits.length > 0 && (
                          <ul className="mt-1 space-y-0.5 border-t border-border/50 pt-1">
                            {gitStatus?.unpushed_commits.map(
                              (c: { hash: string; message: string }) => (
                                <li
                                  key={c.hash}
                                  className="flex gap-1.5 text-[11px] leading-tight"
                                >
                                  <code className="shrink-0 text-muted-foreground">
                                    {c.hash}
                                  </code>
                                  <span className="truncate">{c.message}</span>
                                </li>
                              )
                            )}
                            {pushCount > gitStatus?.unpushed_commits.length && (
                              <li className="text-[11px] text-muted-foreground">
                                ...and{' '}
                                {pushCount - gitStatus?.unpushed_commits.length}{' '}
                                more
                              </li>
                            )}
                          </ul>
                        )}
                    </TooltipContent>
                  </Tooltip>
                )}
              </>
            )}

            {/* Uncommitted changes */}
            {hasUncommitted && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium">
                    <span className="text-green-500">+{uncommittedAdded}</span>
                    <span className="text-muted-foreground">/</span>
                    <span className="text-red-500">-{uncommittedRemoved}</span>
                  </span>
                </TooltipTrigger>
                <TooltipContent>{`Uncommitted: +${uncommittedAdded}/-${uncommittedRemoved} lines`}</TooltipContent>
              </Tooltip>
            )}
          </div>
        </WorktreeContextMenu>

        {/* Expandable session list — grouped by status or flat chronological */}
        {isExpanded &&
          (groupByStatus ? sessionGroups.length > 0 : flatCards.length > 0) && (
            <div className={cn('border-l border-border/40 py-0.5', 'ml-3')}>
              {groupByStatus
                ? sessionGroups.map(group => {
                    const groupConfig = statusConfig[group.indicatorStatus]
                    return (
                      <div key={group.key}>
                        <div className="flex items-center gap-1.5 pl-3 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                          <StatusIndicator
                            status={groupConfig.indicatorStatus}
                            variant={groupConfig.indicatorVariant}
                            shape={groupConfig.indicatorShape}
                            label={group.title}
                            className="h-1.5 w-1.5 shrink-0"
                          />
                          <span>{group.title}</span>
                          <span className="text-muted-foreground/60">
                            {group.cards.length}
                          </span>
                        </div>
                        {group.cards.map(card => {
                          const config = statusConfig[card.status]
                          const forkTitle = collapsedForkDisplayName(
                            card.session.name,
                            parentNameInList(
                              card.session.forked_from_session_id,
                              sessionsData?.sessions ?? []
                            )
                          )
                          // "Finished" = same signal that drives the unread bell in the
                          // top navbar (isActionable + not yet opened since last
                          // update). Tint clears as soon as the session is opened.
                          const isFinished = isUnread(card.session)
                          const isActive = activeSessionId === card.session.id
                          const isActiveSelected = isActive && isSelected
                          const isDetached = detachedSessionIds.has(
                            card.session.id
                          )
                          return (
                            <SidebarSessionContextMenu
                              key={card.session.id}
                              card={card}
                              worktreeId={worktree.id}
                              worktreePath={worktree.path}
                              projectPath={projectPath}
                              projectName={projectName}
                              onArchive={handleArchiveSession}
                              onDelete={handleDeleteSession}
                              onLabelOpen={id => {
                                setLabelTargetSessionId(id)
                                setLabelModalOpen(true)
                              }}
                              onSessionSelect={handleSessionSelect}
                            >
                              <button
                                type="button"
                                className={cn(
                                  'flex w-full items-center gap-1.5 pl-3 py-1 cursor-pointer text-sm truncate text-left',
                                  isActiveSelected &&
                                    (isFinished
                                      ? 'text-foreground bg-green-500/[0.12] font-medium'
                                      : 'text-foreground bg-primary/10 font-medium'),
                                  !isActiveSelected &&
                                    isActive &&
                                    'text-foreground/80 hover:text-foreground',
                                  !isActiveSelected &&
                                    !isActive &&
                                    'text-muted-foreground hover:text-foreground',
                                  !isActiveSelected &&
                                    (isFinished
                                      ? 'bg-green-500/[0.09] hover:bg-green-500/[0.15]'
                                      : 'hover:bg-accent/50')
                                )}
                                // [STRAJK FORK] Reveal-in-sidebar target. See
                                // xx-reveal-active-session-in-sidebar.md.
                                data-sidebar-session-id={card.session.id}
                                onClick={e =>
                                  handleSessionRowClick(e, card.session)
                                }
                                // middleClickClose spreads onMouseDown/onAuxClick handlers; our
                                // SidebarSessionContextMenu doesn't forward arbitrary props, so they
                                // must attach to this clickable row element directly.
                                {...middleClickClose(() =>
                                  handleSessionMiddleClose(card.session)
                                )}
                              >
                                <StatusLegendTooltip
                                  status={config.indicatorStatus}
                                  variant={config.indicatorVariant}
                                  current={card.status}
                                  className="h-1.5 w-1.5 shrink-0"
                                />
                                <span
                                  className="truncate text-xs"
                                  title={`${config.label}: ${forkTitle.fullName}`}
                                >
                                  {forkTitle.label}
                                </span>
                                {isDetached && (
                                  <PanelTopOpen
                                    className="h-3 w-3 shrink-0 text-primary/70"
                                    aria-label="Detached session window open"
                                  />
                                )}
                                {sessionsWithScratchpad?.has(
                                  card.session.id
                                ) && (
                                  <StickyNote
                                    className="h-3 w-3 shrink-0 text-muted-foreground/60"
                                    aria-label="Has scratchpad notes"
                                  />
                                )}
                                <SessionSourceIndicator
                                  source={card.session.source}
                                  cronId={card.session.cron_id}
                                  sessionName={card.session.name}
                                  projectPath={projectPath}
                                />
                                <SessionSavedIndicator
                                  saved={isSaved(card.session)}
                                />
                                <SessionBookmarkIndicator
                                  sessionId={card.session.id}
                                  className="ml-auto"
                                />
                                {card.label && (
                                  <div
                                    className="ml-auto h-2 w-2 shrink-0 rounded-full"
                                    style={{
                                      backgroundColor: card.label.color,
                                    }}
                                    title={card.label.name}
                                  />
                                )}
                              </button>
                            </SidebarSessionContextMenu>
                          )
                        })}
                      </div>
                    )
                  })
                : flatCards.map(card => {
                    const config = statusConfig[card.status]
                    const forkTitle = collapsedForkDisplayName(
                      card.session.name,
                      parentNameInList(
                        card.session.forked_from_session_id,
                        sessionsData?.sessions ?? []
                      )
                    )
                    const isFinished = isUnread(card.session)
                    const isActive = activeSessionId === card.session.id
                    const isActiveSelected = isActive && isSelected
                    const isDetached = detachedSessionIds.has(card.session.id)
                    return (
                      <SidebarSessionContextMenu
                        key={card.session.id}
                        card={card}
                        worktreeId={worktree.id}
                        worktreePath={worktree.path}
                        projectPath={projectPath}
                        projectName={projectName}
                        onArchive={handleArchiveSession}
                        onDelete={handleDeleteSession}
                        onLabelOpen={id => {
                          setLabelTargetSessionId(id)
                          setLabelModalOpen(true)
                        }}
                        onSessionSelect={handleSessionSelect}
                      >
                        <button
                          type="button"
                          className={cn(
                            'flex w-full items-center gap-1.5 pl-3 py-1 cursor-pointer text-sm truncate text-left',
                            isActiveSelected &&
                              (isFinished
                                ? 'text-foreground bg-green-500/[0.12] font-medium'
                                : 'text-foreground bg-primary/10 font-medium'),
                            !isActiveSelected &&
                              isActive &&
                              'text-foreground/80 hover:text-foreground',
                            !isActiveSelected &&
                              !isActive &&
                              'text-muted-foreground hover:text-foreground',
                            !isActiveSelected &&
                              (isFinished
                                ? 'bg-green-500/[0.09] hover:bg-green-500/[0.15]'
                                : 'hover:bg-accent/50')
                          )}
                          // [STRAJK FORK] Reveal-in-sidebar target. See
                          // xx-reveal-active-session-in-sidebar.md.
                          data-sidebar-session-id={card.session.id}
                          onClick={e => handleSessionRowClick(e, card.session)}
                          // middleClickClose spreads onMouseDown/onAuxClick handlers; our
                          // SidebarSessionContextMenu doesn't forward arbitrary props, so they
                          // must attach to this clickable row element directly.
                          {...middleClickClose(() =>
                            handleSessionMiddleClose(card.session)
                          )}
                        >
                          <StatusLegendTooltip
                            status={config.indicatorStatus}
                            variant={config.indicatorVariant}
                            current={card.status}
                            className="h-1.5 w-1.5 shrink-0"
                          />
                          <span
                            className="truncate text-xs"
                            title={`${config.label}: ${forkTitle.fullName}`}
                          >
                            {forkTitle.label}
                          </span>
                          {isDetached && (
                            <PanelTopOpen
                              className="h-3 w-3 shrink-0 text-primary/70"
                              aria-label="Detached session window open"
                            />
                          )}
                          {sessionsWithScratchpad?.has(card.session.id) && (
                            <StickyNote
                              className="h-3 w-3 shrink-0 text-muted-foreground/60"
                              aria-label="Has scratchpad notes"
                            />
                          )}
                          <SessionSourceIndicator
                            source={card.session.source}
                            cronId={card.session.cron_id}
                            sessionName={card.session.name}
                            projectPath={projectPath}
                          />
                          <SessionSavedIndicator
                            saved={isSaved(card.session)}
                          />
                          <SessionBookmarkIndicator
                            sessionId={card.session.id}
                            className="ml-auto"
                          />
                          {card.label && (
                            <div
                              className="ml-auto h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: card.label.color }}
                              title={card.label.name}
                            />
                          )}
                        </button>
                      </SidebarSessionContextMenu>
                    )
                  })}
            </div>
          )}

        <CloseWorktreeDialog
          open={!!closeConfirm}
          onOpenChange={open => {
            if (!open) setCloseConfirm(null)
          }}
          onConfirm={() => {
            const intent = closeConfirm
            setCloseConfirm(null)
            if (!intent) return
            if (intent.mode === 'session' && intent.sessionId) {
              handleDeleteSession(intent.sessionId)
            } else {
              handleArchiveOrClose()
            }
          }}
          branchName={worktree.branch}
          mode={closeConfirm?.mode ?? 'worktree'}
        />
      </div>

      <LabelModal
        isOpen={labelModalOpen}
        onClose={() => {
          setLabelModalOpen(false)
          setLabelTargetSessionId(null)
        }}
        sessionId={labelTargetSessionId}
        currentLabel={labelTargetCard?.label ?? null}
      />
    </>
  )
}

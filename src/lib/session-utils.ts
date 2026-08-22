import {
  CheckCircle2,
  AlertTriangle,
  CirclePause,
  HelpCircle,
  FileText,
} from 'lucide-react'
import { useProjectsStore } from '@/store/projects-store'
import { useChatStore } from '@/store/chat-store'
import { useUIStore } from '@/store/ui-store'
import {
  FINISHED_UNREAD_STATUSES,
  hasPendingSessionApproval,
  isUnreadSession,
} from '@/components/unread/unread-utils'
import type { Session } from '@/types/chat'

/** A session with its parent project/worktree context */
export interface SessionListItem {
  session: Session
  projectId: string
  projectName: string
  worktreeId: string
  worktreeName: string
  worktreePath: string
}

/**
 * Whether a session has a notification-worthy status (completed/cancelled/crashed/
 * waiting/reviewing), regardless of whether the user has already seen it.
 *
 * Mirrors the conditions of upstream's `isUnreadSession` minus the seen check, so
 * the history modal lists exactly the sessions the bell can mark unread. Reuses
 * upstream's helpers rather than re-listing statuses, so upstream fixes (e.g.
 * mid-turn approval queues, issue #626) apply here for free.
 */
export function isActionable(session: Session): boolean {
  if (session.archived_at) return false
  const hasFinishedRun =
    session.last_run_status &&
    FINISHED_UNREAD_STATUSES.includes(session.last_run_status)
  const isWaiting =
    session.waiting_for_input || hasPendingSessionApproval(session)
  return !!(
    hasFinishedRun ||
    isWaiting ||
    session.is_reviewing ||
    session.review_results
  )
}

/** Whether a session is actionable AND the user hasn't opened it since its last update */
export function isUnread(session: Session): boolean {
  return isUnreadSession(session)
}

/**
 * [strajk-fork] Whether a session is saved for later (Slack-style triage marker).
 * Archived sessions never count as saved — archiving takes them out of the picture.
 * See .strajk/customizations/xx-saved-sessions.md.
 */
export function isSaved(session: Session): boolean {
  return !!session.saved_at && !session.archived_at
}

/** Format a unix timestamp (seconds or ms) to relative time like "2m ago", "3h ago" */
export function formatRelativeTime(timestamp: number): string {
  const ms = timestamp < 1_000_000_000_000 ? timestamp * 1000 : timestamp
  const diffMs = Date.now() - ms
  if (diffMs < 0) return 'just now'
  const minuteMs = 60_000
  const hourMs = 60 * minuteMs
  const dayMs = 24 * hourMs
  if (diffMs < hourMs)
    return `${Math.max(1, Math.floor(diffMs / minuteMs))}m ago`
  if (diffMs < dayMs) return `${Math.floor(diffMs / hourMs)}h ago`
  return `${Math.floor(diffMs / dayMs)}d ago`
}

/** Get display info (icon, label, color) for a session's current state */
export function getSessionStatus(session: Session) {
  // Prefer specific actionable reasons over generic waiting (matches canvas)
  const hasCodexPermission =
    (session.pending_codex_permission_requests?.length ?? 0) > 0 ||
    (session.pending_opencode_permission_requests?.length ?? 0) > 0 ||
    (session.pending_permission_denials?.length ?? 0) > 0
  const hasCodexCommand =
    (session.pending_codex_command_approval_requests?.length ?? 0) > 0
  const hasCodexUserInput =
    (session.pending_codex_user_input_requests?.length ?? 0) > 0
  const hasCodexMcp =
    (session.pending_codex_mcp_elicitation_requests?.length ?? 0) > 0
  const hasCodexTool =
    (session.pending_codex_dynamic_tool_call_requests?.length ?? 0) > 0

  if (hasCodexPermission) {
    return {
      icon: AlertTriangle,
      label: 'Permission required',
      className: 'text-yellow-500',
    }
  }
  if (hasCodexCommand) {
    return {
      icon: AlertTriangle,
      label: 'Command approval required',
      className: 'text-yellow-500',
    }
  }
  if (hasCodexTool) {
    return {
      icon: AlertTriangle,
      label: 'Tool approval required',
      className: 'text-yellow-500',
    }
  }
  if (hasCodexMcp) {
    return {
      icon: HelpCircle,
      label: 'MCP input required',
      className: 'text-yellow-500',
    }
  }
  if (hasCodexUserInput) {
    return {
      icon: HelpCircle,
      label: 'Input required',
      className: 'text-yellow-500',
    }
  }
  if (session.waiting_for_input) {
    const isPlan = session.waiting_for_input_type === 'plan'
    return {
      icon: isPlan ? FileText : HelpCircle,
      label: isPlan ? 'Plan approval required' : 'Input required',
      className: 'text-yellow-500',
    }
  }
  if (
    session.scheduled_wakeup ||
    (session.scheduled_messages?.length ?? 0) > 0
  ) {
    return {
      icon: CirclePause,
      label: 'Scheduled',
      className: 'text-cyan-500',
    }
  }
  const config: Record<
    string,
    { icon: typeof CheckCircle2; label: string; className: string }
  > = {
    completed: {
      icon: CheckCircle2,
      label: 'Completed',
      className: 'text-green-500',
    },
    cancelled: {
      icon: CirclePause,
      label: 'Cancelled',
      className: 'text-muted-foreground',
    },
    crashed: {
      icon: AlertTriangle,
      label: 'Crashed',
      className: 'text-destructive',
    },
  }
  if (session.last_run_status && config[session.last_run_status]) {
    return config[session.last_run_status]
  }
  return null
}

/**
 * Cross-project-aware navigation to a session.
 * Handles project switching, clearActiveWorktree, setActiveSession,
 * setLastOpenedForProject, and the cross-project auto-open vs same-project
 * event dispatch pattern.
 */
export function navigateToSession(item: SessionListItem): void {
  const { selectedProjectId, selectProject } = useProjectsStore.getState()
  const { setActiveSession, clearActiveWorktree, setLastOpenedForProject } =
    useChatStore.getState()

  const crossProject = selectedProjectId !== item.projectId
  if (crossProject) {
    selectProject(item.projectId)
  }

  clearActiveWorktree()
  setActiveSession(item.worktreeId, item.session.id)
  setLastOpenedForProject(item.projectId, item.worktreeId, item.session.id)

  if (crossProject) {
    // Component remounts with new projectId key — use store-based auto-open
    useUIStore
      .getState()
      .markWorktreeForAutoOpenSession(item.worktreeId, item.session.id)
  } else {
    // Same project, component stays mounted — use event
    setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('open-session-modal', {
          detail: {
            sessionId: item.session.id,
            worktreeId: item.worktreeId,
            worktreePath: item.worktreePath,
          },
        })
      )
    }, 50)
  }
}

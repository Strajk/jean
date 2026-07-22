import type { QueryClient } from '@tanstack/react-query'
import { invoke } from '@/lib/transport'
import { chatQueryKeys } from '@/services/chat'
import type {
  AllSessionsResponse,
  Session,
  WorktreeSessions,
} from '@/types/chat'

/**
 * [strajk-fork] "Saved / Save for later" — Slack-style triage marker.
 * Mirrors session-read-state.ts: a single-field flip on Session persisted via
 * the Tauri backend, with optimistic patching of both the per-worktree and
 * ['all-sessions'] caches so the Saved tab / count update instantly.
 * See .strajk/customizations/xx-saved-sessions.md.
 */

/** Optimistically patch saved_at (and optionally last_opened_at) in both caches. */
function updateSessionSavedCaches(
  queryClient: QueryClient,
  worktreeId: string,
  sessionId: string,
  patch: Partial<Pick<Session, 'saved_at' | 'last_opened_at'>>
): void {
  const updateSession = (cachedSession: Session): Session =>
    cachedSession.id === sessionId
      ? { ...cachedSession, ...patch }
      : cachedSession

  queryClient.setQueriesData<WorktreeSessions>(
    { queryKey: chatQueryKeys.sessions(worktreeId) },
    old =>
      old
        ? {
            ...old,
            sessions: old.sessions.map(updateSession),
          }
        : old
  )

  queryClient.setQueryData<AllSessionsResponse>(['all-sessions'], old =>
    old
      ? {
          ...old,
          entries: old.entries.map(entry => ({
            ...entry,
            sessions: entry.sessions.map(updateSession),
          })),
        }
      : old
  )
}

/**
 * Toggle a session's "saved for later" state.
 *
 * When saving (`saved === true`) we ALSO bump last_opened_at (mark read). The
 * described flow is triage — you're going through unreads and postpone one that
 * needs more thought — so saving must remove it from the unread queue, otherwise
 * "save for later" wouldn't clear anything. Unsaving leaves read state untouched.
 */
export async function setSessionSavedState(
  queryClient: QueryClient,
  worktreeId: string,
  sessionId: string,
  saved: boolean
): Promise<void> {
  const nowSeconds = Math.floor(Date.now() / 1000)

  if (saved) {
    await invoke('set_session_saved', { sessionId })
    // Mark read so the saved session leaves the unread queue.
    await invoke('set_session_last_opened', { sessionId })
    updateSessionSavedCaches(queryClient, worktreeId, sessionId, {
      saved_at: nowSeconds,
      last_opened_at: nowSeconds,
    })
  } else {
    await invoke('clear_session_saved', { sessionId })
    updateSessionSavedCaches(queryClient, worktreeId, sessionId, {
      saved_at: undefined,
    })
  }

  await Promise.all([
    queryClient.invalidateQueries({
      queryKey: chatQueryKeys.sessions(worktreeId),
    }),
    queryClient.invalidateQueries({ queryKey: ['all-sessions'] }),
  ])
}

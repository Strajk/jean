import type { QueryClient } from '@tanstack/react-query'
import { invoke } from '@/lib/transport'
import { chatQueryKeys } from '@/services/chat'
import type {
  AllSessionsResponse,
  Session,
  WorktreeSessions,
} from '@/types/chat'

export function getCachedSession(
  queryClient: QueryClient,
  worktreeId: string,
  sessionId: string
): Session | undefined {
  return queryClient
    .getQueryData<WorktreeSessions>(chatQueryKeys.sessions(worktreeId))
    ?.sessions.find(session => session.id === sessionId)
}

export function updateSessionReadStateCaches(
  queryClient: QueryClient,
  worktreeId: string,
  sessionId: string,
  nextLastOpenedAt: number | undefined
): void {
  const updateSession = (cachedSession: Session): Session =>
    cachedSession.id === sessionId
      ? { ...cachedSession, last_opened_at: nextLastOpenedAt }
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

export async function setSessionUnreadState(
  queryClient: QueryClient,
  worktreeId: string,
  sessionId: string,
  unread: boolean
): Promise<void> {
  const nextLastOpenedAt = unread ? undefined : Math.floor(Date.now() / 1000)

  await invoke(
    unread ? 'clear_session_last_opened' : 'set_session_last_opened',
    {
      sessionId,
    }
  )
  updateSessionReadStateCaches(
    queryClient,
    worktreeId,
    sessionId,
    nextLastOpenedAt
  )
  await Promise.all([
    queryClient.invalidateQueries({
      queryKey: chatQueryKeys.sessions(worktreeId),
    }),
    queryClient.invalidateQueries({ queryKey: ['all-sessions'] }),
  ])
}

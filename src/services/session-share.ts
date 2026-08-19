import { useQuery } from '@tanstack/react-query'
import { invoke } from '@/lib/transport'
import type { SessionShareInfo, ShareTtl } from '@/types/session-share'

export const sessionShareQueryKey = (sessionId: string) =>
  ['session-share', sessionId] as const

export async function createSessionShare(input: {
  sessionId: string
  ttl: ShareTtl
  cloudflareBaseUrl?: string
}): Promise<SessionShareInfo> {
  return invoke<SessionShareInfo>('create_session_share', {
    sessionId: input.sessionId,
    ttl: input.ttl,
    cloudflareBaseUrl: input.cloudflareBaseUrl,
  })
}

export async function getSessionShare(
  sessionId: string
): Promise<SessionShareInfo | null> {
  return invoke<SessionShareInfo | null>('get_session_share', { sessionId })
}

export async function revokeSessionShare(sessionId: string): Promise<boolean> {
  return invoke<boolean>('revoke_session_share', { sessionId })
}

export function useSessionShare(sessionId: string | null) {
  return useQuery({
    queryKey: sessionId
      ? sessionShareQueryKey(sessionId)
      : ['session-share', 'none'],
    queryFn: () => getSessionShare(sessionId as string),
    enabled: !!sessionId,
    staleTime: 10_000,
  })
}

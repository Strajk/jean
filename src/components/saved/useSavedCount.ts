import { useMemo } from 'react'
import { useAllSessions } from '@/services/chat'
import { isSaved } from '@/lib/session-utils'

/** Returns the number of saved-for-later sessions across all projects. */
export function useSavedCount(): number {
  const { data: allSessions } = useAllSessions(true)

  return useMemo(() => {
    if (!allSessions) return 0

    let count = 0
    for (const entry of allSessions.entries) {
      for (const session of entry.sessions) {
        if (isSaved(session)) count++
      }
    }
    return count
  }, [allSessions])
}

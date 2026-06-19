import { useSyncExternalStore } from 'react'
import { listen } from '@/lib/transport'

interface DetachedSessionWindowEvent {
  sessionId?: string
}

let detachedSessionIds = new Set<string>()
let detachedSessionSnapshot: ReadonlySet<string> = detachedSessionIds
const listeners = new Set<() => void>()

function emitChange() {
  detachedSessionSnapshot = new Set(detachedSessionIds)
  for (const listener of listeners) listener()
}

export function getDetachedSessionIdsSnapshot(): ReadonlySet<string> {
  return detachedSessionSnapshot
}

export function subscribeDetachedSessionIds(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useDetachedSessionIds(): ReadonlySet<string> {
  return useSyncExternalStore(
    subscribeDetachedSessionIds,
    getDetachedSessionIdsSnapshot,
    getDetachedSessionIdsSnapshot
  )
}

export function setSessionDetached(sessionId: string, detached: boolean): void {
  if (!sessionId) return

  const alreadyDetached = detachedSessionIds.has(sessionId)
  if (detached === alreadyDetached) return

  detachedSessionIds = new Set(detachedSessionIds)
  if (detached) {
    detachedSessionIds.add(sessionId)
  } else {
    detachedSessionIds.delete(sessionId)
  }
  emitChange()
}

export async function startDetachedSessionWindowEventSync(): Promise<
  () => void
> {
  const unlistenOpened = await listen<DetachedSessionWindowEvent>(
    'detached-session-window-opened',
    event => {
      if (event.payload.sessionId) {
        setSessionDetached(event.payload.sessionId, true)
      }
    }
  )
  const unlistenClosed = await listen<DetachedSessionWindowEvent>(
    'detached-session-window-closed',
    event => {
      if (event.payload.sessionId) {
        setSessionDetached(event.payload.sessionId, false)
      }
    }
  )

  return () => {
    unlistenOpened()
    unlistenClosed()
  }
}

export function resetDetachedSessionStateForTests(): void {
  detachedSessionIds = new Set()
  emitChange()
}

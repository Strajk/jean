import { toast } from 'sonner'
import { isNativeApp } from '@/lib/environment'
import { invoke } from '@/lib/transport'
import { setSessionDetached } from '@/lib/detached-session-state'

export interface DetachedSessionParams {
  sessionId: string
  worktreeId: string
  worktreePath: string
  projectName?: string
  sessionName?: string
}

export function parseDetachedSessionParams(
  search: string = window.location.search
): DetachedSessionParams | null {
  const params = new URLSearchParams(search)
  if (params.get('detached') !== 'session') return null

  const sessionId = params.get('sessionId')?.trim()
  const worktreeId = params.get('worktreeId')?.trim()
  const worktreePath = params.get('worktreePath')?.trim()
  const projectName = params.get('projectName')?.trim() || undefined
  const sessionName = params.get('sessionName')?.trim() || undefined

  if (!sessionId || !worktreeId || !worktreePath) return null

  return { sessionId, worktreeId, worktreePath, projectName, sessionName }
}

export async function openDetachedSessionWindow(
  params: DetachedSessionParams
): Promise<void> {
  if (!isNativeApp()) {
    toast.error('Detached session windows are only available in the native app')
    return
  }

  await invoke('open_detached_session_window', {
    sessionId: params.sessionId,
    worktreeId: params.worktreeId,
    worktreePath: params.worktreePath,
    projectName: params.projectName ?? null,
    sessionName: params.sessionName ?? null,
  })
  setSessionDetached(params.sessionId, true)
}

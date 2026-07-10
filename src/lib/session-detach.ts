import { toast } from 'sonner'
import { isNativeApp } from '@/lib/environment'
import { openDetachedSessionWindow } from '@/lib/detached-session-window'
import type { SessionListItem } from '@/lib/session-utils'

export function canDetachSessionToWindow(): boolean {
  return isNativeApp()
}

export async function detachSessionListItem(
  item: SessionListItem
): Promise<boolean> {
  if (!canDetachSessionToWindow()) {
    toast.error('Detached session windows are only available in the native app')
    return false
  }

  try {
    await openDetachedSessionWindow({
      sessionId: item.session.id,
      worktreeId: item.worktreeId,
      worktreePath: item.worktreePath,
      projectName: item.projectName,
      sessionName: item.session.name,
    })
    return true
  } catch (error) {
    toast.error(
      `Failed to detach session: ${
        error instanceof Error ? error.message : String(error)
      }`
    )
    return false
  }
}

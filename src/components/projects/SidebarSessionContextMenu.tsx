import { type ReactNode, useCallback } from 'react'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { SessionContextMenuItems } from '@/components/chat/SessionContextMenuItems'
import type { SessionCardData } from '@/components/chat/session-card-utils'

interface SidebarSessionContextMenuProps {
  card: SessionCardData
  worktreeId: string
  worktreePath?: string
  projectPath?: string
  projectName?: string
  onArchive: (sessionId: string) => void
  onDelete: (sessionId: string) => void
  onLabelOpen: (sessionId: string) => void
  onSessionSelect: (sessionId: string) => void
  children: ReactNode
}

export function SidebarSessionContextMenu({
  card,
  worktreeId,
  worktreePath,
  projectPath,
  projectName,
  onArchive,
  onDelete,
  onLabelOpen,
  onSessionSelect,
  children,
}: SidebarSessionContextMenuProps) {
  const { session } = card

  // Sidebar rename selects the session first (so the rename input it targets is
  // mounted), then dispatches the rename command after the context menu closes.
  const handleRename = useCallback(() => {
    onSessionSelect(session.id)
    setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('command:rename-session', {
          detail: { sessionId: session.id },
        })
      )
    }, 150)
  }, [session.id, onSessionSelect])

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-64">
        <SessionContextMenuItems
          card={card}
          worktreeId={worktreeId}
          worktreePath={worktreePath}
          projectPath={projectPath}
          projectName={projectName}
          onRename={handleRename}
          onLabelToggle={() => onLabelOpen(session.id)}
          onArchive={() => onArchive(session.id)}
          onDelete={() => onDelete(session.id)}
        />
      </ContextMenuContent>
    </ContextMenu>
  )
}

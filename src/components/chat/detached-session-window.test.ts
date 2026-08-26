import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const readSource = (path: string) =>
  readFileSync(join(process.cwd(), path), 'utf8')

describe('detached session window integration', () => {
  it('renders detached windows without the main app chrome', () => {
    const appSource = readSource('src/App.tsx')

    expect(appSource).toContain('parseDetachedSessionParams()')
    expect(appSource).toContain('<DetachedSessionWindow params={params} />')
    expect(appSource).toContain('return <MainApp />')
  })

  it('passes a direct session id to ChatWindow to avoid changing active tabs', () => {
    const chatWindowSource = readSource('src/components/chat/ChatWindow.tsx')
    const detachedWindowSource = readSource(
      'src/components/chat/DetachedSessionWindow.tsx'
    )

    expect(chatWindowSource).toContain('sessionId?: string')
    expect(chatWindowSource).toContain(
      'let activeSessionId = propSessionId ?? storeActiveSessionId'
    )
    expect(chatWindowSource).toContain('if (propSessionId) return')
    expect(detachedWindowSource).toContain('sessionId={params.sessionId}')
    expect(detachedWindowSource).toContain('params.projectName')
    expect(detachedWindowSource).not.toContain('data-tauri-drag-region')
    expect(detachedWindowSource).not.toContain('Close detached session window')
  })

  it('keeps scratchpad shortcuts available in detached windows', () => {
    const detachedWindowSource = readSource(
      'src/components/chat/DetachedSessionWindow.tsx'
    )

    expect(detachedWindowSource).toContain('useDetachedScratchpadShortcuts()')
    expect(detachedWindowSource).toContain('toggle_session_scratchpad')
    expect(detachedWindowSource).toContain('toggle_project_scratchpad')
    expect(detachedWindowSource).toContain('toggle_session_references')
    expect(detachedWindowSource).toContain('open_chat_minimap')
    expect(detachedWindowSource).toContain('open_keyboard_cheatsheet')
    expect(detachedWindowSource).toContain('<KeyboardCheatsheetOverlay />')
    expect(detachedWindowSource).toContain('<Scratchpad />')
    expect(detachedWindowSource).toContain('<SessionReferencesPanel />')
  })

  it('exposes detach actions in session-level surfaces only', () => {
    const toolbarSource = readSource('src/components/chat/ChatToolbar.tsx')
    const modalSource = readSource('src/components/chat/SessionChatModal.tsx')
    // The per-session context menu (Detach Session item) is shared between the
    // chat header tabs and the sidebar session rows via SessionContextMenuItems.
    const sessionMenuSource = readSource(
      'src/components/chat/SessionContextMenuItems.tsx'
    )
    const worktreeItemSource = readSource(
      'src/components/projects/WorktreeItem.tsx'
    )
    const chatWindowSource = readSource('src/components/chat/ChatWindow.tsx')

    expect(chatWindowSource).not.toContain('onDetachSession')
    expect(toolbarSource).not.toContain('Detach Session')
    expect(toolbarSource).not.toContain('aria-label="Detach session"')
    // Modal keeps its toolbar detach button for the active session.
    expect(modalSource).toContain('currentSession && isNativeApp()')
    expect(modalSource).toContain('handleDetachSession(currentSession)')
    expect(modalSource).toContain('projectName: project?.name')
    // Shared session context menu offers Detach Session (native-only, gated on
    // worktreePath), used by both the chat header tabs and the sidebar rows.
    expect(sessionMenuSource).toContain('Detach Session')
    expect(sessionMenuSource).toContain('isNativeApp() && worktreePath')
    expect(worktreeItemSource).toContain('handleDetachedSessionSelect')
    expect(worktreeItemSource).toContain('projectName,')
    expect(worktreeItemSource).toContain('useDetachedSessionIds')
    expect(worktreeItemSource).toContain('Detached session window open')
    expect(worktreeItemSource).toContain('if (e.shiftKey)')
    expect(worktreeItemSource).toContain(
      'void handleDetachedSessionSelect(session)'
    )
    expect(worktreeItemSource).not.toContain(
      'if (e.shiftKey) {\n        e.preventDefault()\n        handleSessionSelect'
    )
  })
})

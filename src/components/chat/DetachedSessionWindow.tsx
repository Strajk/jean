import { useEffect, useRef, useState } from 'react'
import { ChatWindow } from '@/components/chat/ChatWindow'
import { Scratchpad } from '@/components/scratchpad/Scratchpad'
import { SessionReferencesPanel } from '@/components/chat/SessionReferencesPanel'
import { useChatStore } from '@/store/chat-store'
import { useUIStore } from '@/store/ui-store'
import { useSessionStatePersistence } from '@/hooks/useSessionStatePersistence'
import type { DetachedSessionParams } from '@/lib/detached-session-window'
import { usePreferences } from '@/services/preferences'
import {
  DEFAULT_KEYBINDINGS,
  eventToShortcutString,
  type KeybindingsMap,
} from '@/types/keybindings'
import { TOGGLE_CHAT_MINIMAP_EVENT } from './chat-nav-utils'
import { KeyboardCheatsheetOverlay } from '@/components/keyboard-cheatsheet/KeyboardCheatsheetOverlay'

interface DetachedSessionWindowProps {
  params: DetachedSessionParams
}

function useDetachedScratchpadShortcuts() {
  const { data: preferences } = usePreferences()
  const keybindingsRef = useRef<KeybindingsMap>(DEFAULT_KEYBINDINGS)

  useEffect(() => {
    keybindingsRef.current = {
      ...DEFAULT_KEYBINDINGS,
      ...(preferences?.keybindings ?? {}),
    }
  }, [preferences?.keybindings])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const shortcut = eventToShortcutString(event)
      if (!shortcut) return

      const keybindings = keybindingsRef.current
      const wantsReferences = shortcut === keybindings.toggle_session_references
      const wantsMinimap = shortcut === keybindings.open_chat_minimap
      const wantsCheatsheet = shortcut === keybindings.open_keyboard_cheatsheet
      let scope: 'session' | 'project' | null = null
      if (shortcut === keybindings.toggle_session_scratchpad) {
        scope = 'session'
      } else if (shortcut === keybindings.toggle_project_scratchpad) {
        scope = 'project'
      }
      if (!wantsReferences && !scope && !wantsMinimap && !wantsCheatsheet)
        return

      const activeElement = document.activeElement
      if (
        activeElement instanceof HTMLElement &&
        activeElement.closest('.xterm, [data-terminal-emulator]')
      ) {
        return
      }

      event.preventDefault()
      event.stopPropagation()
      if (wantsReferences) {
        useUIStore.getState().toggleReferencesPanel()
        return
      }
      if (wantsMinimap) {
        window.dispatchEvent(new CustomEvent(TOGGLE_CHAT_MINIMAP_EVENT))
        return
      }
      if (wantsCheatsheet) {
        useUIStore.getState().toggleKeyboardCheatsheet()
        return
      }
      if (scope) useUIStore.getState().toggleScratchpad(scope)
    }

    document.addEventListener('keydown', handleKeyDown, { capture: true })
    return () => {
      document.removeEventListener('keydown', handleKeyDown, { capture: true })
    }
  }, [])
}

export function DetachedSessionWindow({ params }: DetachedSessionWindowProps) {
  useSessionStatePersistence()
  useDetachedScratchpadShortcuts()

  const scratchpadScope = useUIStore(state => state.scratchpadOpen)
  const [shouldRenderScratchpad, setShouldRenderScratchpad] = useState(false)
  const referencesPanelOpen = useUIStore(state => state.referencesPanelOpen)
  const [shouldRenderReferencesPanel, setShouldRenderReferencesPanel] =
    useState(false)

  useEffect(() => {
    if (scratchpadScope) setShouldRenderScratchpad(true)
  }, [scratchpadScope])

  useEffect(() => {
    if (referencesPanelOpen) setShouldRenderReferencesPanel(true)
  }, [referencesPanelOpen])

  useEffect(() => {
    document.title = [
      'Jean',
      params.projectName,
      params.sessionName ?? 'Detached session',
    ]
      .filter(Boolean)
      .join(' · ')
  }, [params.projectName, params.sessionName])

  useEffect(() => {
    useChatStore.setState(state => ({
      sessionWorktreeMap: {
        ...state.sessionWorktreeMap,
        [params.sessionId]: params.worktreeId,
      },
      worktreePaths: {
        ...state.worktreePaths,
        [params.worktreeId]: params.worktreePath,
      },
    }))
    const chatStore = useChatStore.getState()
    chatStore.setActiveWorktree(params.worktreeId, params.worktreePath)
    chatStore.setActiveSession(params.worktreeId, params.sessionId)
    useUIStore.getState().setUIStateInitialized(true)
  }, [params.sessionId, params.worktreeId, params.worktreePath])

  return (
    <div className="h-screen min-h-0 w-screen min-w-0 overflow-hidden bg-background">
      <ChatWindow
        isModal
        worktreeId={params.worktreeId}
        worktreePath={params.worktreePath}
        sessionId={params.sessionId}
      />
      {shouldRenderScratchpad && <Scratchpad />}
      {shouldRenderReferencesPanel && <SessionReferencesPanel />}
      <KeyboardCheatsheetOverlay />
    </div>
  )
}

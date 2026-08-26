import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DetachedSessionWindow } from './DetachedSessionWindow'
import { useUIStore } from '@/store/ui-store'

vi.mock('@/components/chat/ChatWindow', () => ({
  ChatWindow: () => <div data-testid="detached-chat" />,
}))

vi.mock('@/components/scratchpad/Scratchpad', () => ({
  Scratchpad: () => <div data-testid="scratchpad" />,
}))

vi.mock('@/components/chat/SessionReferencesPanel', () => ({
  SessionReferencesPanel: () => <div data-testid="references-panel" />,
}))

vi.mock('@/components/keyboard-cheatsheet/KeyboardCheatsheetOverlay', () => ({
  KeyboardCheatsheetOverlay: () => <div data-testid="keyboard-cheatsheet" />,
}))

vi.mock('@/hooks/useSessionStatePersistence', () => ({
  useSessionStatePersistence: vi.fn(),
}))

vi.mock('@/services/preferences', () => ({
  usePreferences: () => ({
    data: {
      keybindings: {
        toggle_session_scratchpad: 'mod+j',
        toggle_project_scratchpad: 'mod+shift+j',
        toggle_session_references: 'mod+shift+l',
        open_chat_minimap: 'mod+alt+o',
        open_keyboard_cheatsheet: 'mod+slash',
      },
    },
  }),
}))

const params = {
  sessionId: 'session-1',
  worktreeId: 'worktree-1',
  worktreePath: '/tmp/worktree',
  projectName: 'Jean',
  sessionName: 'Detached chat',
}

describe('DetachedSessionWindow scratchpad shortcuts', () => {
  beforeEach(() => {
    useUIStore.setState({
      scratchpadOpen: null,
      referencesPanelOpen: false,
    })
  })

  it('opens the session scratchpad from the detached window shortcut host', () => {
    render(<DetachedSessionWindow params={params} />)

    fireEvent.keyDown(document, {
      key: 'j',
      code: 'KeyJ',
      ctrlKey: true,
    })

    expect(useUIStore.getState().scratchpadOpen).toBe('session')
    expect(screen.getByTestId('scratchpad')).toBeInTheDocument()
  })

  it('respects the configured project scratchpad shortcut in detached windows', () => {
    render(<DetachedSessionWindow params={params} />)

    fireEvent.keyDown(document, {
      key: 'j',
      code: 'KeyJ',
      ctrlKey: true,
      shiftKey: true,
    })

    expect(useUIStore.getState().scratchpadOpen).toBe('project')
    expect(screen.getByTestId('scratchpad')).toBeInTheDocument()
  })

  it('opens the session references panel from the detached window shortcut', () => {
    render(<DetachedSessionWindow params={params} />)

    fireEvent.keyDown(document, {
      key: 'l',
      code: 'KeyL',
      ctrlKey: true,
      shiftKey: true,
    })

    expect(useUIStore.getState().referencesPanelOpen).toBe(true)
    expect(screen.getByTestId('references-panel')).toBeInTheDocument()
  })

  it('dispatches the conversation minimap toggle from the detached window shortcut', () => {
    render(<DetachedSessionWindow params={params} />)
    const listener = vi.fn()
    window.addEventListener('toggle-chat-minimap', listener)

    fireEvent.keyDown(document, {
      key: 'o',
      code: 'KeyO',
      ctrlKey: true,
      altKey: true,
    })

    expect(listener).toHaveBeenCalledTimes(1)
    window.removeEventListener('toggle-chat-minimap', listener)
  })

  it('opens the keyboard cheatsheet from the detached window shortcut', () => {
    useUIStore.setState({ keyboardCheatsheetOpen: false })
    render(<DetachedSessionWindow params={params} />)

    fireEvent.keyDown(document, {
      key: '/',
      code: 'Slash',
      ctrlKey: true,
    })

    expect(useUIStore.getState().keyboardCheatsheetOpen).toBe(true)
  })
})

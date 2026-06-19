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

vi.mock('@/hooks/useSessionStatePersistence', () => ({
  useSessionStatePersistence: vi.fn(),
}))

vi.mock('@/services/preferences', () => ({
  usePreferences: () => ({
    data: {
      keybindings: {
        toggle_session_scratchpad: 'mod+j',
        toggle_project_scratchpad: 'mod+shift+j',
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
    useUIStore.setState({ scratchpadOpen: null })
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
})

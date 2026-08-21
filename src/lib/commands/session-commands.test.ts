import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useUIStore } from '@/store/ui-store'
import { sessionCommands } from './session-commands'
import { TOGGLE_CHAT_MINIMAP_EVENT } from '@/components/chat/chat-nav-utils'

describe('Share transcript command', () => {
  beforeEach(() => {
    useUIStore.setState({ shareTranscriptSessionId: null })
  })

  it('is available in the command palette', () => {
    const command = sessionCommands.find(
      cmd => cmd.id === 'session.share-transcript'
    )
    expect(command).toBeDefined()
    expect(command?.shortcut).toBeUndefined()
  })
})

describe('Session references command', () => {
  beforeEach(() => {
    useUIStore.setState({ referencesPanelOpen: false })
  })

  it('is available in the command palette and toggles the panel', () => {
    const command = sessionCommands.find(
      cmd => cmd.id === 'session.references.toggle'
    )

    expect(command).toBeDefined()
    expect(command?.isAvailable).toBeUndefined()
    expect(command?.shortcut).toBe('mod+shift+l')

    command?.execute({} as never)
    expect(useUIStore.getState().referencesPanelOpen).toBe(true)
    command?.execute({} as never)
    expect(useUIStore.getState().referencesPanelOpen).toBe(false)
  })
})

describe('Browse scratchpads command', () => {
  beforeEach(() => {
    useUIStore.setState({ scratchpadBrowserOpen: false })
  })

  it('is available in the command palette and opens the browser', () => {
    const command = sessionCommands.find(
      cmd => cmd.id === 'session.scratchpads.browse'
    )

    expect(command).toBeDefined()
    expect(command?.shortcut).toBe('mod+shift+alt+j')

    command?.execute({} as never)
    expect(useUIStore.getState().scratchpadBrowserOpen).toBe(true)
  })
})

describe('Conversation minimap command', () => {
  it('is available in the command palette and dispatches the toggle event', () => {
    const command = sessionCommands.find(
      cmd => cmd.id === 'session.chat-minimap.open'
    )

    expect(command).toBeDefined()
    expect(command?.shortcut).toBe('mod+alt+o')

    const listener = vi.fn()
    window.addEventListener(TOGGLE_CHAT_MINIMAP_EVENT, listener)
    command?.execute({} as never)
    window.removeEventListener(TOGGLE_CHAT_MINIMAP_EVENT, listener)

    expect(listener).toHaveBeenCalledTimes(1)
  })
})

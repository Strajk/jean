import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { useUIStore } from '@/store/ui-store'
import { DEFAULT_KEYBINDINGS } from '@/types/keybindings'
import { useMainWindowEventListeners } from './useMainWindowEventListeners'

const { mockInvoke, mockListen } = vi.hoisted(() => ({
  mockInvoke: vi.fn().mockResolvedValue(undefined),
  mockListen: vi.fn().mockResolvedValue(() => {
    /* noop cleanup */
  }),
}))

vi.mock('@/lib/transport', () => ({
  invoke: mockInvoke,
  listen: mockListen,
  listenLocal: mockListen,
}))

vi.mock('@/lib/environment', async importOriginal => ({
  ...((await importOriginal()) as object),
  isNativeApp: () => true,
  hasBackend: () => true,
}))

vi.mock('@/lib/platform', async importOriginal => {
  const actual = await importOriginal()
  return {
    ...(actual as object),
    get isClientMacOS() {
      return true
    },
  }
})

vi.mock('./use-command-context', () => ({
  useCommandContext: () => ({
    openPreferences: vi.fn(),
    showToast: vi.fn(),
  }),
}))

vi.mock('@/services/preferences', async importOriginal => {
  const actual = await importOriginal()
  return {
    ...(actual as object),
    usePreferences: () => ({
      data: {
        keybindings: {
          ...DEFAULT_KEYBINDINGS,
          // Live prefs: Cmd+Shift+[ / ] switch session tabs. The picker
          // reuses those chords to cycle its own tabs while open.
          previous_session: 'mod+shift+bracketleft',
          next_session: 'mod+shift+bracketright',
        },
      },
    }),
  }
})

let queryClient: QueryClient

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
}

function mountOpenDialog() {
  const dialog = document.createElement('div')
  dialog.setAttribute('role', 'dialog')
  dialog.setAttribute('data-state', 'open')
  document.body.appendChild(dialog)
}

function dispatchBracket(
  side: 'left' | 'right',
  modifiers: { metaKey?: boolean; shiftKey?: boolean; altKey?: boolean } = {}
) {
  document.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: side === 'left' ? '[' : ']',
      code: side === 'left' ? 'BracketLeft' : 'BracketRight',
      bubbles: true,
      cancelable: true,
      ...modifiers,
    })
  )
}

describe('session picker tab cycling', () => {
  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })
    document.body.innerHTML = ''
    useUIStore.setState({
      sessionHistoryOpen: false,
      sessionPickerMode: 'finished',
      sessionChatModalOpen: false,
      gitDiffModalOpen: false,
      planDialogOpen: false,
    })
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('cycles picker tabs with Cmd+Shift+[ / ] while the picker is open', () => {
    mountOpenDialog()
    useUIStore.setState({
      sessionHistoryOpen: true,
      sessionPickerMode: 'finished',
    })
    const switched = vi.fn()
    window.addEventListener('switch-session', switched)

    const { unmount } = renderHook(() => useMainWindowEventListeners(), {
      wrapper,
    })

    dispatchBracket('right', { metaKey: true, shiftKey: true })
    expect(useUIStore.getState().sessionPickerMode).toBe('history')
    dispatchBracket('right', { metaKey: true, shiftKey: true })
    expect(useUIStore.getState().sessionPickerMode).toBe('saved')
    dispatchBracket('left', { metaKey: true, shiftKey: true })
    expect(useUIStore.getState().sessionPickerMode).toBe('history')
    expect(switched).not.toHaveBeenCalled()

    window.removeEventListener('switch-session', switched)
    unmount()
  })

  it('still switches session tabs with Cmd+Shift+[ / ] when the picker is closed', () => {
    useUIStore.setState({
      sessionHistoryOpen: false,
      sessionPickerMode: 'finished',
    })
    const switched = vi.fn()
    window.addEventListener('switch-session', switched)

    const { unmount } = renderHook(() => useMainWindowEventListeners(), {
      wrapper,
    })

    dispatchBracket('right', { metaKey: true, shiftKey: true })
    expect(switched).toHaveBeenCalledTimes(1)
    expect((switched.mock.calls[0]?.[0] as CustomEvent).detail).toEqual({
      direction: 'next',
    })
    dispatchBracket('left', { metaKey: true, shiftKey: true })
    expect(switched).toHaveBeenCalledTimes(2)
    expect((switched.mock.calls[1]?.[0] as CustomEvent).detail).toEqual({
      direction: 'previous',
    })
    expect(useUIStore.getState().sessionPickerMode).toBe('finished')

    window.removeEventListener('switch-session', switched)
    unmount()
  })
})

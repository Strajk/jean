import { fireEvent, render, screen } from '@/test/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { KeyboardCheatsheetOverlay } from './KeyboardCheatsheetOverlay'
import { useUIStore } from '@/store/ui-store'
import { KEYBINDING_DEFINITIONS } from '@/types/keybindings'
import { DISMISS_TRANSIENT_UI_EVENT } from '@/lib/dismiss-transient-ui'

const environmentMocks = vi.hoisted(() => ({
  isNativeApp: true,
}))

vi.mock('@/lib/environment', () => ({
  isNativeApp: () => environmentMocks.isNativeApp,
  hasBackend: () => false,
  hasBackendTransport: () => false,
}))

describe('KeyboardCheatsheetOverlay', () => {
  beforeEach(() => {
    environmentMocks.isNativeApp = true
    useUIStore.setState({
      keyboardCheatsheetOpen: false,
      preferencesOpen: false,
      preferencesPane: null,
    })
  })

  it('renders nothing in web access', () => {
    environmentMocks.isNativeApp = false
    useUIStore.setState({ keyboardCheatsheetOpen: true })
    const { container } = render(<KeyboardCheatsheetOverlay />)
    expect(container).toBeEmptyDOMElement()
  })

  it('lists every shortcut grouped by category', () => {
    useUIStore.setState({ keyboardCheatsheetOpen: true })
    render(<KeyboardCheatsheetOverlay />)

    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' })
    expect(dialog).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Chat' })).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Navigation' })
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Git' })).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Sessions' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Plan & modes' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Workspace' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Find & jump' })
    ).toBeInTheDocument()
    expect(
      screen.getByText('Keyboard shortcuts', { selector: 'span' })
    ).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(
      KEYBINDING_DEFINITIONS.length
    )
  })

  it('filters the catalog as the user types', () => {
    useUIStore.setState({ keyboardCheatsheetOpen: true })
    render(<KeyboardCheatsheetOverlay />)

    fireEvent.change(screen.getByLabelText('Filter shortcuts'), {
      target: { value: 'commit' },
    })
    expect(screen.getByText('Open commit modal')).toBeInTheDocument()
    expect(screen.queryByText('Focus chat input')).not.toBeInTheDocument()
  })

  it('opens Settings → Keybindings from the footer', () => {
    useUIStore.setState({ keyboardCheatsheetOpen: true })
    render(<KeyboardCheatsheetOverlay />)

    fireEvent.click(
      screen.getByRole('button', { name: /customize in settings/i })
    )
    expect(useUIStore.getState().keyboardCheatsheetOpen).toBe(false)
    expect(useUIStore.getState().preferencesOpen).toBe(true)
    expect(useUIStore.getState().preferencesPane).toBe('keybindings')
  })

  it('closes on connection-loss dismiss', () => {
    useUIStore.setState({ keyboardCheatsheetOpen: true })
    render(<KeyboardCheatsheetOverlay />)

    fireEvent(window, new CustomEvent(DISMISS_TRANSIENT_UI_EVENT))
    expect(useUIStore.getState().keyboardCheatsheetOpen).toBe(false)
  })
})

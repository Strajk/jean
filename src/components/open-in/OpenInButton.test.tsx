import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test/test-utils'
import { OpenInButton } from './OpenInButton'

const mocks = vi.hoisted(() => ({
  openIn: 'editor' as 'editor' | 'terminal' | 'finder' | 'github',
  editor: 'cursor',
  canNative: true,
  canEditor: true,
  openInEditor: vi.fn(),
}))

vi.mock('@/lib/environment', () => ({
  canOpenNativeApps: () => mocks.canNative,
  canOpenInEditor: () => mocks.canEditor,
}))

vi.mock('@/services/preferences', () => ({
  usePreferences: () => ({
    data: {
      open_in: mocks.openIn,
      editor: mocks.editor,
      terminal: 'terminal',
    },
  }),
}))

vi.mock('@/services/projects', () => ({
  useOpenWorktreeInEditor: () => ({ mutate: mocks.openInEditor }),
  useOpenWorktreeInTerminal: () => ({ mutate: vi.fn() }),
  useOpenWorktreeInFinder: () => ({ mutate: vi.fn() }),
  useOpenBranchOnGitHub: () => ({ mutate: vi.fn() }),
}))

describe('OpenInButton', () => {
  beforeEach(() => {
    mocks.openIn = 'editor'
    mocks.editor = 'cursor'
    mocks.canNative = true
    mocks.canEditor = true
    mocks.openInEditor.mockReset()
  })

  it('shows an icon-only default action labeled by the configured editor', async () => {
    const user = userEvent.setup()
    render(<OpenInButton worktreePath="/repo" />)

    const trigger = screen.getByRole('button', { name: 'Open in Cursor' })
    expect(trigger).toHaveClass('h-6', 'w-6')
    expect(trigger).not.toHaveTextContent('Open in Cursor')
    expect(
      screen.getByRole('button', { name: 'More Open in options' })
    ).toBeInTheDocument()

    await user.click(trigger)
    expect(mocks.openInEditor).toHaveBeenCalledWith({
      worktreePath: '/repo',
      editor: 'cursor',
    })
  })

  it('is hidden when no native open targets are available', () => {
    mocks.canNative = false
    mocks.canEditor = false
    render(<OpenInButton worktreePath="/repo" />)

    expect(
      screen.queryByRole('button', { name: /Open in/ })
    ).toBeNull()
  })
})

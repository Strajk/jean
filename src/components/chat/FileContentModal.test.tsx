import { fireEvent, render, screen } from '@/test/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { FileContentModal } from './FileContentModal'

vi.mock('@/lib/transport', () => ({
  // Never settles, so the modal stays in its loading state for these tests.
  // Expression body rather than an empty block to satisfy no-empty-function.
  invoke: vi.fn(() => new Promise<never>(() => undefined)),
}))

vi.mock('@/hooks/use-theme', () => ({
  useTheme: () => ({ theme: 'light' }),
}))

vi.mock('@/services/preferences', () => ({
  usePreferences: () => ({ data: undefined }),
}))

describe('FileContentModal', () => {
  it('closes on Escape even though outside-click dismiss is blocked', () => {
    const onClose = vi.fn()
    render(<FileContentModal filePath="/tmp/example.ts" onClose={onClose} />)

    expect(screen.getByText('example.ts')).toBeInTheDocument()

    fireEvent.keyDown(document.body, { key: 'Escape' })

    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('does not close on Escape when a child popover is open', () => {
    const onClose = vi.fn()
    render(<FileContentModal filePath="/tmp/example.ts" onClose={onClose} />)

    const popover = document.createElement('div')
    popover.setAttribute('data-slot', 'popover-content')
    document.body.appendChild(popover)

    fireEvent.keyDown(document.body, { key: 'Escape' })

    expect(onClose).not.toHaveBeenCalled()
    popover.remove()
  })
})

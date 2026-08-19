import { fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@/test/test-utils'
import { useUIStore } from '@/store/ui-store'
import { ShareTranscriptDialog } from './ShareTranscriptDialog'

const invoke = vi.fn()

vi.mock('@/lib/transport', () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}))

vi.mock('@/lib/clipboard', () => ({
  copyToClipboard: vi.fn().mockResolvedValue(undefined),
}))

function renderDialog() {
  return render(<ShareTranscriptDialog />)
}

describe('ShareTranscriptDialog', () => {
  beforeEach(() => {
    invoke.mockReset()
    useUIStore.setState({ shareTranscriptSessionId: 'sess-1' })
  })

  it('creates a share and shows the public URL', async () => {
    invoke.mockImplementation(async (command: string) => {
      if (command === 'get_session_share') return null
      if (command === 'create_session_share') {
        return {
          token: 'abc',
          sessionId: 'sess-1',
          sessionName: 'Demo',
          url: 'https://macbook.ts.net/share/abc',
          createdAt: 1,
          expiresAt: 2,
          ttl: '24h',
          ingress: 'funnel',
        }
      }
      throw new Error(`unexpected ${command}`)
    })

    renderDialog()
    expect(
      await screen.findByText(/read-only page for colleagues/i)
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /share and copy/i }))
    expect(await screen.findByDisplayValue(/\/share\/abc/)).toBeInTheDocument()
    expect(invoke).toHaveBeenCalledWith(
      'create_session_share',
      expect.objectContaining({ sessionId: 'sess-1', ttl: '24h' })
    )
  })
})

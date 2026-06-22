// Split out from WebAccessPane.test.tsx: upstream owns WebAccessPane.test.tsx
// (headless/browser-mode coverage) with contradictory module mocks
// (isNativeApp = false). This fork-only Tailscale MagicDNS test needs
// isNativeApp = true, so it lives in its own file to avoid mock collisions and
// to keep our customization's conflict surface off upstream's test file.
import { render, screen } from '@/test/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { invoke } from '@/lib/transport'
import { WebAccessPane } from './WebAccessPane'

const mocks = vi.hoisted(() => ({
  patchPreferencesMutate: vi.fn(),
  patchPreferencesMutateAsync: vi.fn(),
}))

vi.mock('@/lib/environment', () => ({
  isNativeApp: () => true,
}))

vi.mock('@/lib/transport', () => ({
  invoke: vi.fn(),
}))

vi.mock('@/lib/platform', () => ({
  openExternal: vi.fn(),
}))

vi.mock('@/lib/clipboard', () => ({
  copyToClipboard: vi.fn(),
}))

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}))

vi.mock('@/services/preferences', () => ({
  usePreferences: () => ({
    data: {
      http_server_auto_start: false,
      http_server_bind_host: '100.101.41.49',
      http_server_localhost_only: false,
      http_server_port: 3456,
      http_server_token: 'pref-token',
      http_server_token_required: true,
    },
  }),
  usePatchPreferences: () => ({
    mutate: mocks.patchPreferencesMutate,
    mutateAsync: mocks.patchPreferencesMutateAsync,
  }),
}))

describe('WebAccessPane', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(invoke).mockImplementation(async (command: string) => {
      if (command === 'get_http_server_status') {
        return {
          running: true,
          port: 3456,
          url: 'http://100.101.41.49:3456',
          token: 'server-token',
          bind_host: '100.101.41.49',
          localhost_only: false,
        }
      }
      if (command === 'get_tailscale_status') {
        return {
          running: true,
          hostname: 'macbook-pro-m5.anaconda-beaver.ts.net',
        }
      }
      if (command === 'list_http_bind_host_options') return []
      throw new Error(`Unexpected command ${command}`)
    })
  })

  it('shows the Tailscale MagicDNS URL with the active access token', async () => {
    render(<WebAccessPane />)

    expect(
      await screen.findByDisplayValue(
        'http://macbook-pro-m5.anaconda-beaver.ts.net:3456?token=server-token'
      )
    ).toBeInTheDocument()
  })
})

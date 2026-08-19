export type ShareTtl = '1h' | '24h' | '7d' | 'until_quit'

export type ShareIngress = 'funnel' | 'cloudflare' | 'local'

export interface SessionShareInfo {
  token: string
  sessionId: string
  sessionName: string
  url: string
  createdAt: number
  expiresAt: number | null
  ttl: ShareTtl
  ingress: ShareIngress
  warning?: string
}

export interface SharedTranscriptEntry {
  id: string
  type: 'user' | 'assistant'
  text: string
  timestamp: number
  tools?: { name: string; target?: string }[]
}

export interface SharedTranscript {
  sessionName: string
  updatedAt: number
  expiresAt?: number | null
  running: boolean
  entries: SharedTranscriptEntry[]
}

export const SHARE_TTL_OPTIONS: { value: ShareTtl; label: string }[] = [
  { value: '1h', label: '1 hour' },
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: 'until_quit', label: 'Until I quit Jean' },
]

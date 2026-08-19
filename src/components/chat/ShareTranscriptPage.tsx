// [strajk-fork] Public colleague view. Reuses Jean's Markdown renderer.
// See xx-session-share.md.
import { useEffect, useRef, useState } from 'react'
import { Markdown } from '@/components/ui/markdown'
import { cn } from '@/lib/utils'

interface SharedTool {
  name: string
  target?: string
}

interface SharedEntry {
  id: string
  type: 'user' | 'assistant'
  text: string
  timestamp: number
  tools?: SharedTool[]
}

interface SharedTranscript {
  sessionName: string
  updatedAt: number
  expiresAt?: number | null
  running: boolean
  entries: SharedEntry[]
}

function formatExpiry(expiresAt?: number | null): string {
  if (!expiresAt) return 'until Jean quits'
  const ms = (expiresAt > 1e12 ? expiresAt : expiresAt * 1000) - Date.now()
  if (ms <= 0) return 'expired'
  const mins = Math.round(ms / 60_000)
  if (mins < 90) return `expires in ${mins}m`
  const hours = Math.round(mins / 60)
  if (hours < 40) return `expires in ${hours}h`
  return `expires in ${Math.round(hours / 24)}d`
}

function formatTime(ts: number): string {
  if (!ts) return ''
  const date = new Date(ts > 1e12 ? ts : ts * 1000)
  return date.toLocaleString()
}

export function ShareTranscriptPage({ token }: { token: string }) {
  const [data, setData] = useState<SharedTranscript | null>(null)
  const [error, setError] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)

  useEffect(() => {
    let cancelled = false
    const poll = async () => {
      stickRef.current =
        window.innerHeight + window.scrollY >= document.body.scrollHeight - 80
      try {
        const response = await fetch(
          `/share/${encodeURIComponent(token)}/transcript`,
          {
            cache: 'no-store',
          }
        )
        if (cancelled) return
        if (response.status === 404) {
          setError('This share link was not found. It may have been revoked.')
          return
        }
        if (response.status === 410) {
          setError('This share link has expired.')
          return
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const next = (await response.json()) as SharedTranscript
        setData(next)
        setError(null)
      } catch {
        if (!cancelled) {
          setError(
            'Jean is offline. This page will update when the app is running again.'
          )
        }
      }
    }

    void poll()
    const id = window.setInterval(() => void poll(), 4000)
    return () => {
      cancelled = true
      window.clearInterval(id)
    }
  }, [token])

  useEffect(() => {
    if (stickRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [data])

  if (error && !data) {
    return (
      <main className="mx-auto max-w-2xl px-5 py-16">
        <h1 className="text-lg font-semibold">Shared transcript</h1>
        <p className="mt-2 text-sm text-muted-foreground">{error}</p>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-2xl px-5 py-8 pb-16">
      <header className="mb-6 border-b border-border pb-4">
        <h1 className="text-lg font-semibold">
          {data?.sessionName || 'Session'}
        </h1>
        <p className="mt-1 text-xs text-muted-foreground">
          {[
            data?.running ? 'agent working' : 'idle',
            'updates every few seconds',
            formatExpiry(data?.expiresAt),
          ].join(' · ')}
        </p>
        {error && (
          <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
            {error}
          </p>
        )}
      </header>

      <div className="space-y-6">
        {(data?.entries ?? []).map(entry => (
          <article key={entry.id} className="min-w-0">
            <div className="mb-1.5 text-[11px] uppercase tracking-wide text-muted-foreground">
              {entry.type === 'user' ? 'You' : 'Assistant'}
              {entry.timestamp ? ` · ${formatTime(entry.timestamp)}` : ''}
            </div>
            {entry.tools && entry.tools.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {entry.tools.map((tool, index) => (
                  <span
                    key={`${entry.id}-${index}`}
                    className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"
                  >
                    <span className="font-medium text-foreground">
                      {tool.name}
                    </span>
                    {tool.target ? ` ${tool.target}` : ''}
                  </span>
                ))}
              </div>
            )}
            {entry.text &&
              (entry.type === 'assistant' ? (
                <Markdown readonly compact>
                  {entry.text}
                </Markdown>
              ) : (
                <div
                  className={cn(
                    'whitespace-pre-wrap rounded-lg bg-muted/70 px-3 py-2 text-sm'
                  )}
                >
                  {entry.text}
                </div>
              ))}
          </article>
        ))}
        {data && data.entries.length === 0 && (
          <p className="text-sm text-muted-foreground">No messages yet.</p>
        )}
      </div>
      <div ref={bottomRef} />
    </main>
  )
}

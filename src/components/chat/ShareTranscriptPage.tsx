// [strajk-fork] Public colleague view. Reuses Jean's Markdown renderer.
// See xx-session-share.md.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, Link as LinkIcon } from 'lucide-react'
import { Markdown } from '@/components/ui/markdown'
import { copyToClipboard } from '@/lib/clipboard'
import {
  collapseShareTools,
  collectTouchedFiles,
  fileLabel,
  formatShareRelativeTime,
  groupShareTurns,
  parseSharePermalinkHash,
  partitionShareFiles,
  partitionShareTools,
  SHARE_TOOL_CHIP_LIMIT,
  sharePermalinkId,
  sharePermalinkUrl,
  toolsInTurn,
  type ShareTurn,
  type SharedTool,
} from './share-transcript-view'
import './ShareTranscriptPage.css'

interface SharedTranscript {
  sessionName: string
  updatedAt: number
  expiresAt?: number | null
  running: boolean
  entries: {
    id: string
    type: 'user' | 'assistant'
    text: string
    timestamp: number
    tools?: SharedTool[]
  }[]
}

function ToolChips({ tools }: { tools: SharedTool[] }) {
  const [expanded, setExpanded] = useState(false)
  const collapsed = collapseShareTools(tools)
  const { shown, hidden } = partitionShareTools(collapsed, expanded)
  if (collapsed.length === 0) return null

  return (
    <div className="mt-2 flex flex-wrap items-center gap-0.5">
      {shown.map((tool, index) => (
        <span
          key={`${tool.name}-${tool.target ?? ''}-${index}`}
          className="share-tool-chip max-w-full truncate rounded border border-black/8 bg-black/[0.04] px-1 py-px font-mono text-neutral-500 dark:border-white/10 dark:bg-white/5 dark:text-neutral-400"
          title={
            tool.target
              ? `${tool.name} ${tool.target}`
              : tool.count > 1
                ? `${tool.name} ×${tool.count}`
                : tool.name
          }
        >
          <span className="font-medium text-neutral-700 dark:text-neutral-300">
            {tool.name}
          </span>
          {tool.count > 1 ? <span> ×{tool.count}</span> : null}
          {tool.target ? <span> {tool.target}</span> : null}
        </span>
      ))}
      {hidden > 0 ? (
        <button
          type="button"
          className="share-tool-chip rounded px-1 py-px text-neutral-500 underline-offset-2 hover:text-neutral-800 hover:underline dark:hover:text-neutral-200"
          onClick={() => setExpanded(true)}
        >
          +{hidden} more
        </button>
      ) : null}
      {expanded && collapsed.length > SHARE_TOOL_CHIP_LIMIT ? (
        <button
          type="button"
          className="share-tool-chip rounded px-1 py-px text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
          onClick={() => setExpanded(false)}
        >
          Show less
        </button>
      ) : null}
    </div>
  )
}

function ShowWork({ turn }: { turn: ShareTurn }) {
  const [open, setOpen] = useState(false)
  const tools = toolsInTurn(turn)
  if (tools.length === 0) return null
  const files = collectTouchedFiles(tools)
  const preview =
    files.length === 0
      ? null
      : files.slice(0, 3).map(fileLabel).join(', ') +
        (files.length > 3 ? ` +${files.length - 3}` : '')

  return (
    <div className="my-2">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <button
          type="button"
          className="shrink-0 text-[11px] text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
          aria-expanded={open}
          onClick={() => setOpen(value => !value)}
        >
          {open ? 'Hide Work' : 'Show Work'} {open ? '⌃' : '›'}
        </button>
        {!open && preview ? (
          <span className="text-[11px] italic text-neutral-400">
            Touched {preview}
          </span>
        ) : null}
      </div>
      {open ? <ToolChips tools={tools} /> : null}
    </div>
  )
}

function PermalinkButton({ messageId }: { messageId: string }) {
  const [copied, setCopied] = useState(false)

  return (
    <button
      type="button"
      className="share-permalink"
      aria-label="Copy link to this message"
      onClick={() => {
        void copyToClipboard(sharePermalinkUrl(messageId))
          .then(() => {
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1500)
          })
          .catch(() => undefined)
      }}
    >
      {copied ? (
        <Check className="size-3" strokeWidth={2} />
      ) : (
        <LinkIcon className="size-3" strokeWidth={2} />
      )}
    </button>
  )
}

function ShareMessage({
  messageId,
  align,
  targeted,
  children,
}: {
  messageId: string
  align: 'start' | 'end'
  targeted: boolean
  children: ReactNode
}) {
  return (
    <div
      id={sharePermalinkId(messageId)}
      className={
        (align === 'end'
          ? 'share-msg group relative ml-auto w-fit max-w-[92%] md:max-w-[80%]'
          : 'share-msg group relative min-w-0') +
        (targeted ? ' share-permalink-target' : '')
      }
    >
      <PermalinkButton messageId={messageId} />
      {children}
    </div>
  )
}

function FilesRail({ files }: { files: string[] }) {
  if (files.length === 0) return null
  const { shown, hidden } = partitionShareFiles(files)
  return (
    <aside className="share-files-rail sticky top-6 hidden w-52 shrink-0 self-start lg:block">
      <p className="share-files-label mb-2 font-medium uppercase text-neutral-400">
        Files
      </p>
      <ul className="space-y-0.5">
        {shown.map(path => (
          <li
            key={path}
            className="truncate font-mono text-neutral-500"
            title={path}
          >
            {fileLabel(path)}
          </li>
        ))}
      </ul>
      {hidden > 0 ? (
        <p className="mt-1.5 text-neutral-400">+{hidden} more</p>
      ) : null}
    </aside>
  )
}

export function ShareTranscriptPage({ token }: { token: string }) {
  const [data, setData] = useState<SharedTranscript | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const bottomRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(!window.location.hash)
  const [hash, setHash] = useState(() => window.location.hash)
  const landedHash = useRef<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const poll = async () => {
      const pendingPermalink = parseSharePermalinkHash(window.location.hash)
      stickRef.current =
        (!pendingPermalink || landedHash.current === window.location.hash) &&
        window.innerHeight + window.scrollY >= document.body.scrollHeight - 80
      try {
        const response = await fetch(
          `/share/${encodeURIComponent(token)}/transcript`,
          { cache: 'no-store' }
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
        setNow(Date.now())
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
    const onHash = () => {
      landedHash.current = null
      setHash(window.location.hash)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    if (stickRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [data])

  useEffect(() => {
    if (!data) return
    const messageId = parseSharePermalinkHash(hash)
    if (!messageId) return
    const el = document.getElementById(sharePermalinkId(messageId))
    if (!el) return
    if (landedHash.current === hash) return
    landedHash.current = hash
    stickRef.current = false
    requestAnimationFrame(() => {
      el.scrollIntoView({ block: 'center' })
    })
  }, [data, hash])

  useEffect(() => {
    if (data?.sessionName) {
      document.title = `${data.sessionName} · Jean`
    }
  }, [data?.sessionName])

  const turns = useMemo(
    () => groupShareTurns(data?.entries ?? []),
    [data?.entries]
  )
  const files = useMemo(
    () => collectTouchedFiles(turns.flatMap(toolsInTurn)),
    [turns]
  )
  const updated = data?.updatedAt
    ? formatShareRelativeTime(data.updatedAt, now)
    : ''
  const targetMessageId = parseSharePermalinkHash(hash)

  const shell =
    'min-h-dvh bg-[#fafaf8] font-[family-name:var(--font-family-sans)] text-neutral-900 dark:bg-[#0b0d0b] dark:text-neutral-100'

  if (error && !data) {
    return (
      <div className={`flex items-center justify-center px-6 ${shell}`}>
        <div className="max-w-md text-center">
          <h1 className="text-lg font-semibold">Unavailable</h1>
          <p className="mt-2 text-sm text-neutral-500">{error}</p>
        </div>
      </div>
    )
  }

  return (
    <div className={shell}>
      <div className="mx-auto max-w-6xl px-4 py-8 md:px-8 md:py-12">
          <div className="flex gap-10">
            <div className="min-w-0 flex-1">
          <header className="mb-8">
            <h1 className="truncate text-xl font-semibold tracking-tight">
              {data?.sessionName || 'Loading…'}
            </h1>
            {data?.running || updated ? (
              <p className="mt-1 flex items-center gap-1.5 text-[12px] text-neutral-400">
                {data?.running ? (
                  <>
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                    <span className="text-emerald-700 dark:text-emerald-400">
                      Live
                    </span>
                  </>
                ) : null}
                {data?.running && updated ? <span>·</span> : null}
                {updated ? <span>updated {updated}</span> : null}
              </p>
            ) : null}
          </header>
          {error ? (
            <p className="mb-6 rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-400">
              {error}
            </p>
          ) : null}

            <div className="share-md min-w-0 text-[13px] leading-[1.6]">
              <div className="space-y-6">
                {turns.map(turn => (
                  <section key={turn.id} className="min-w-0">
                    {turn.user ? (
                      <ShareMessage
                        messageId={turn.user.id}
                        align="end"
                        targeted={targetMessageId === turn.user.id}
                      >
                        <div className="min-w-0 rounded-2xl rounded-br-md bg-neutral-900 px-3.5 py-2 text-[13px] text-neutral-50 break-words [overflow-wrap:anywhere] [&_*]:!text-neutral-50 [&_a]:!text-neutral-200 [&_code]:!bg-white/10">
                          <Markdown readonly variant="user" breaks>
                            {turn.user.text}
                          </Markdown>
                        </div>
                      </ShareMessage>
                    ) : null}
                    <ShowWork turn={turn} />
                    {turn.assistants.map(entry =>
                      entry.text ? (
                        <ShareMessage
                          key={entry.id}
                          messageId={entry.id}
                          align="start"
                          targeted={targetMessageId === entry.id}
                        >
                          <Markdown readonly>{entry.text}</Markdown>
                        </ShareMessage>
                      ) : null
                    )}
                  </section>
                ))}
                {data && data.entries.length === 0 && (
                  <p className="text-sm text-neutral-400">No messages yet.</p>
                )}
                {data?.running ? (
                  <p className="flex items-center gap-2 text-[13px] text-neutral-400">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                    Working…
                  </p>
                ) : null}
              </div>
              <div ref={bottomRef} />
            </div>
            </div>
            <FilesRail files={files} />
          </div>
      </div>
    </div>
  )
}

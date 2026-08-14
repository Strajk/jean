// ============================================================================
// [STRAJK FORK] Docked panel listing http(s) URLs from the current session.
// See .strajk/customizations/xx-session-references.md.
// ============================================================================
//
// Cmd+Shift+L toggles it. Derived from currently loaded user + assistant
// visible text (not a notes pad). Click opens the URL; the jump icon (or
// Alt/Opt-click) scrolls to the first message that mentioned it.
//
// Styled like the session scratchpad / ephemeral panel: docked right edge,
// pinned below the titlebar. Non-modal (no click-outside backdrop) so you can
// jump to a message and keep reading.

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react'
import { hashKey, useQueryClient } from '@tanstack/react-query'
import { Copy, Link2, Loader2, Locate, X } from 'lucide-react'
import { toast } from 'sonner'
import { chatQueryKeys, useSessionTranscript } from '@/services/chat'
import { copyToClipboard } from '@/lib/clipboard'
import { isNativeApp } from '@/lib/environment'
import { cn } from '@/lib/utils'
import { useChatStore } from '@/store/chat-store'
import { useUIStore } from '@/store/ui-store'
import type { Session } from '@/types/chat'
import { formatShortcutDisplay } from '@/types/keybindings'
import {
  collectSessionReferences,
  dispatchJumpToMessage,
  flattenReferenceHrefs,
  mergeTranscriptMessages,
  type SessionReference,
} from './session-references'

function useActiveSessionScope(): {
  sessionId: string | null
  worktreeId: string | null
  worktreePath: string | null
} {
  const sessionChatModalOpen = useUIStore(state => state.sessionChatModalOpen)
  const sessionChatModalWorktreeId = useUIStore(
    state => state.sessionChatModalWorktreeId
  )
  const activeWorktreeId = useChatStore(state => state.activeWorktreeId)
  const worktreeId = sessionChatModalOpen
    ? (sessionChatModalWorktreeId ?? activeWorktreeId)
    : activeWorktreeId
  const sessionId = useChatStore(state =>
    worktreeId ? (state.activeSessionIds[worktreeId] ?? null) : null
  )
  const worktreePath = useChatStore(state =>
    worktreeId
      ? (state.worktreePaths[worktreeId] ?? state.activeWorktreePath ?? null)
      : null
  )
  return { sessionId, worktreeId, worktreePath }
}

function useCachedSession(sessionId: string | null): Session | undefined {
  const queryClient = useQueryClient()
  const queryKey = chatQueryKeys.session(sessionId ?? '')
  const hashed = hashKey(queryKey)
  return useSyncExternalStore(
    onChange =>
      queryClient.getQueryCache().subscribe(event => {
        if (event.query.queryHash === hashed) onChange()
      }),
    () => (sessionId ? queryClient.getQueryData<Session>(queryKey) : undefined)
  )
}

function ReferenceRow({ item }: { item: SessionReference }) {
  const jump = useCallback(() => {
    dispatchJumpToMessage(item.messageId)
  }, [item.messageId])

  const copy = useCallback(async () => {
    try {
      await copyToClipboard(item.href)
      toast.success('Copied link')
    } catch (error) {
      toast.error(`Copy failed: ${error}`)
    }
  }, [item.href])

  return (
    <div className="group flex items-start gap-1 rounded-md px-1 py-1 hover:bg-accent/60">
      <a
        href={item.href}
        target="_blank"
        rel="noopener noreferrer"
        className="min-w-0 flex-1 rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
        title={item.href}
        onClick={event => {
          if (event.altKey) {
            event.preventDefault()
            jump()
          }
        }}
      >
        <div className="truncate text-sm text-foreground">{item.label}</div>
        <div className="truncate text-[11px] text-muted-foreground">
          {item.href}
        </div>
      </a>
      {item.count > 1 && (
        <span className="mt-0.5 shrink-0 rounded-full bg-muted px-1.5 text-[10px] tabular-nums text-muted-foreground">
          ×{item.count}
        </span>
      )}
      <div className="flex shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        <button
          type="button"
          onClick={jump}
          className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-accent-foreground"
          aria-label={`Jump to first mention of ${item.label}`}
          title="Jump to message"
        >
          <Locate className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void copy()}
          className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-accent-foreground"
          aria-label={`Copy ${item.label}`}
          title="Copy URL"
        >
          <Copy className="size-3.5" />
        </button>
      </div>
    </div>
  )
}

export function SessionReferencesPanel() {
  const open = useUIStore(state => state.referencesPanelOpen)
  const setOpen = useUIStore(state => state.setReferencesPanelOpen)
  const { sessionId, worktreeId, worktreePath } = useActiveSessionScope()
  const liveSession = useCachedSession(sessionId)
  const transcript = useSessionTranscript(
    sessionId,
    worktreeId,
    worktreePath,
    open
  )
  const [copiedAll, setCopiedAll] = useState(false)

  const messages = useMemo(
    () =>
      mergeTranscriptMessages(
        transcript.data?.messages ?? [],
        liveSession?.messages ?? []
      ),
    [transcript.data?.messages, liveSession?.messages]
  )
  const groups = useMemo(() => collectSessionReferences(messages), [messages])
  const hrefs = useMemo(() => flattenReferenceHrefs(groups), [groups])
  const total = hrefs.length

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, setOpen])

  const copyAll = useCallback(async () => {
    if (hrefs.length === 0) return
    try {
      await copyToClipboard(hrefs.join('\n'))
      setCopiedAll(true)
      window.setTimeout(() => setCopiedAll(false), 1200)
      toast.success(`Copied ${hrefs.length} links`)
    } catch (error) {
      toast.error(`Copy failed: ${error}`)
    }
  }, [hrefs])

  if (!open) return null

  return (
    <div
      role="dialog"
      aria-label="Session references"
      className={cn(
        'fixed right-4 bottom-4 top-16 z-50 flex w-[min(480px,calc(100vw-2rem))] flex-col',
        'rounded-lg border border-border bg-popover text-popover-foreground shadow-2xl'
      )}
    >
      <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex min-w-0 flex-col">
          <span className="flex items-center gap-1.5 text-sm font-medium">
            <Link2 className="size-3.5 shrink-0 text-muted-foreground" />
            References
            {transcript.isFetching && (
              <Loader2 className="size-3 animate-spin text-muted-foreground" />
            )}
          </span>
          <span className="text-[11px] text-muted-foreground">
            {isNativeApp()
              ? `${formatShortcutDisplay('mod+shift+l')} · links in this session`
              : 'Links in this session'}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => void copyAll()}
            disabled={total === 0}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-accent-foreground disabled:opacity-40"
            aria-label="Copy all URLs"
            title={copiedAll ? 'Copied' : 'Copy all'}
          >
            <Copy className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            aria-label="Close references"
          >
            <X className="size-4" />
          </button>
        </div>
      </header>

      {!sessionId ? (
        <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-muted-foreground">
          Open a session to see its links.
        </div>
      ) : total === 0 ? (
        <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-muted-foreground">
          {transcript.isFetching
            ? 'Scanning the full session…'
            : 'No links in this session.'}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-2">
          {groups.map(group => (
            <section key={group.host} className="mb-3 last:mb-0">
              <h2 className="px-1 pb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                {group.host}
              </h2>
              <div className="flex flex-col">
                {group.items.map(item => (
                  <ReferenceRow key={item.canonical} item={item} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {sessionId && total > 0 && (
        <footer className="border-t border-border px-3 py-1.5 text-[11px] text-muted-foreground">
          {`${total} unique ${total === 1 ? 'link' : 'links'}`}
          <span className="mx-1.5 text-border">·</span>
          jump icon or Opt-click → source message
        </footer>
      )}
    </div>
  )
}

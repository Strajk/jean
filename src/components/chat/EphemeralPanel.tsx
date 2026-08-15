// ============================================================================
// [STRAJK FORK] Docked side panel for ephemeral (disposable) session prompts.
// ============================================================================
//
// Mounted once in `ChatWindow`. Shows the ephemeral run for the CURRENTLY
// ACTIVE session only (panel is tied to one session — switching away hides it;
// the run keeps going in the background and is waiting when you return).
//
// Styled to match the Session scratchpad: a docked, right-edge panel (not a
// floating/draggable card), pinned below the titlebar. Unlike the scratchpad it
// is NON-modal (no click-outside backdrop) so you can keep reading the original
// conversation while Grok works. Cmd+D toggles it / fires a new run.
//
// Three states: loading (prompt + elapsed time), done (markdown + Discard),
// error (message). Close (X) hides for this session but keeps the result;
// reopen with Cmd+D or ⚡ "Show last result". Discard (trash) removes the run
// from disk.

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Loader2, X, Trash2, Zap } from 'lucide-react'
import { Markdown } from '@/components/ui/markdown'
import { cn } from '@/lib/utils'
import { isNativeApp } from '@/lib/environment'
import { useEphemeralStore } from '@/store/ephemeral-store'

interface EphemeralPanelProps {
  activeSessionId: string | undefined
}

function formatElapsed(ms: number): string {
  const secs = Math.floor(ms / 1000)
  if (secs < 60) return `${secs}s`
  const mins = Math.floor(secs / 60)
  return `${mins}m ${secs % 60}s`
}

export function EphemeralPanel({ activeSessionId }: EphemeralPanelProps) {
  const run = useEphemeralStore(state =>
    activeSessionId ? state.runs[activeSessionId] : undefined
  )
  const dismissed = useEphemeralStore(state =>
    activeSessionId ? Boolean(state.dismissed[activeSessionId]) : false
  )
  const discardRun = useEphemeralStore(state => state.discardRun)
  const dismissPanel = useEphemeralStore(state => state.dismissPanel)

  const isLoading = run?.status === 'loading'

  // Tick the elapsed-time readout once a second while loading. `now` is kept in
  // state (lazy initializer so we don't call the impure Date.now() during
  // render) and refreshed by the interval; elapsed is derived from it below.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!isLoading) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [isLoading])

  if (!activeSessionId || !run || dismissed) return null

  return createPortal(
    // Docked right-edge panel (matches the Session scratchpad). z-50 sits above
    // chat content; non-modal (no backdrop) so the conversation stays readable.
    <div
      role="dialog"
      aria-label="Ephemeral prompt result"
      className={cn(
        'fixed right-4 bottom-4 top-16 z-50 flex w-[min(480px,calc(100vw-2rem))] flex-col',
        'rounded-lg border border-border bg-popover text-popover-foreground shadow-2xl'
      )}
    >
      <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex flex-col min-w-0">
          <span className="flex items-center gap-1.5 text-sm font-medium">
            <Zap className="size-3.5 text-amber-500 shrink-0" />
            Ephemeral
            {isLoading && (
              <Loader2 className="size-3 animate-spin text-muted-foreground" />
            )}
          </span>
          <span className="text-[11px] text-muted-foreground">
            {isNativeApp()
              ? 'Cmd+D · read-only side-analysis (Grok)'
              : 'read-only side-analysis (Grok)'}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => discardRun(activeSessionId)}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-destructive"
            aria-label="Discard"
            title="Discard"
          >
            <Trash2 className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => dismissPanel(activeSessionId)}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            aria-label="Close ephemeral panel"
            title="Close (keeps result)"
          >
            <X className="size-4" />
          </button>
        </div>
      </header>

      {/* The prompt that was fired — the single source of context.
          `select-text` overrides body.native-app { user-select: none }. */}
      <div className="border-b border-border bg-muted/40 px-3 py-2 select-text cursor-text">
        <div className="line-clamp-3 whitespace-pre-wrap break-words text-[11px] italic text-muted-foreground">
          {run.prompt}
        </div>
      </div>

      {/* Body — loading / done / error. */}
      <div className="flex-1 overflow-y-auto p-3 text-sm select-text cursor-text">
        {run.status === 'loading' && (
          <div className="flex items-center gap-2 italic text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            <span>Thinking… {formatElapsed(now - run.startedAt)}</span>
          </div>
        )}
        {run.status === 'done' && (
          <div className="text-foreground/90">
            <Markdown>{run.response}</Markdown>
          </div>
        )}
        {run.status === 'error' && (
          <div className="whitespace-pre-wrap text-xs text-destructive">
            Error: {run.error ?? 'unknown'}
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}

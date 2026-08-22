// ============================================================================
// [STRAJK FORK] Docked side panel for prompt wording review.
// ============================================================================
//
// Mounted once in ChatWindow. Shows the wording-review run for the currently
// active session. Styled like EphemeralPanel (DockedRightPanel, non-modal).
// Primary action on a variant is Insert into composer; Copy is secondary.

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Copy, Loader2, Sparkles, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { DockedRightPanel } from '@/components/layout/DockedRightPanel'
import { copyToClipboard } from '@/lib/clipboard'
import { FOLLOWUP_PREFILL_EVENT } from './FollowUps'
import {
  useWordingReviewStore,
  wordingStyleLabel,
  type WordingReviewVariant,
} from '@/store/wording-review-store'

function insertWordingIntoComposer(sessionId: string, text: string): void {
  const trimmed = text.trim()
  if (!trimmed) return
  window.dispatchEvent(
    new CustomEvent(FOLLOWUP_PREFILL_EVENT, {
      detail: { text: trimmed, sessionId, send: false, replace: true },
    })
  )
}

interface WordingReviewPanelProps {
  activeSessionId: string | undefined
}

function formatElapsed(ms: number): string {
  const secs = Math.floor(ms / 1000)
  if (secs < 60) return `${secs}s`
  const mins = Math.floor(secs / 60)
  return `${mins}m ${secs % 60}s`
}

async function copyVariant(text: string): Promise<void> {
  try {
    await copyToClipboard(text)
    toast.success('Copied wording')
  } catch {
    toast.error('Failed to copy')
  }
}

function VariantCard({
  sessionId,
  variant,
}: {
  sessionId: string
  variant: WordingReviewVariant
}) {
  return (
    <section className="rounded-md border border-border bg-background/60 p-3">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">
          {wordingStyleLabel(variant.style)}
        </h3>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => insertWordingIntoComposer(sessionId, variant.text)}
            className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
            aria-label={`Insert ${wordingStyleLabel(variant.style)} wording`}
          >
            Insert
          </button>
          <button
            type="button"
            onClick={() => void copyVariant(variant.text)}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
            aria-label={`Copy ${wordingStyleLabel(variant.style)} wording`}
          >
            <Copy className="size-3" />
            Copy
          </button>
        </div>
      </div>
      {variant.why ? (
        <p className="mb-2 text-[11px] leading-snug text-muted-foreground">
          {variant.why}
        </p>
      ) : null}
      <pre className="whitespace-pre-wrap break-words font-sans text-sm text-foreground/90">
        {variant.text}
      </pre>
    </section>
  )
}

export function WordingReviewPanel({
  activeSessionId,
}: WordingReviewPanelProps) {
  const run = useWordingReviewStore(state =>
    activeSessionId ? state.runs[activeSessionId] : undefined
  )
  const dismissed = useWordingReviewStore(state =>
    activeSessionId ? Boolean(state.dismissed[activeSessionId]) : false
  )
  const discardRun = useWordingReviewStore(state => state.discardRun)
  const dismissPanel = useWordingReviewStore(state => state.dismissPanel)

  const isLoading = run?.status === 'loading'

  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!isLoading) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [isLoading])

  if (!activeSessionId || !run || dismissed) return null

  return createPortal(
    <DockedRightPanel aria-label="Wording review">
      <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex min-w-0 flex-col">
          <span className="flex items-center gap-1.5 text-sm font-medium">
            <Sparkles className="size-3.5 shrink-0 text-violet-500" />
            Wording
            {isLoading && (
              <Loader2 className="size-3 animate-spin text-muted-foreground" />
            )}
          </span>
          <span className="text-[11px] text-muted-foreground">
            Prompt improver · insert into composer
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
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
            aria-label="Close wording review"
            title="Close (keeps result)"
          >
            <X className="size-4" />
          </button>
        </div>
      </header>

      <div className="cursor-text select-text border-b border-border bg-muted/40 px-3 py-2">
        <div className="line-clamp-3 whitespace-pre-wrap break-words text-[11px] italic text-muted-foreground">
          {run.originalText}
        </div>
      </div>

      <div className="flex-1 cursor-text select-text overflow-y-auto p-3 text-sm">
        {run.status === 'loading' && (
          <div className="flex items-center gap-2 italic text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            <span>Reviewing wording… {formatElapsed(now - run.startedAt)}</span>
          </div>
        )}
        {run.status === 'done' && (
          <div className="flex flex-col gap-3">
            {run.critique ? (
              <p className="text-sm leading-relaxed text-foreground/90">
                {run.critique}
              </p>
            ) : null}
            {run.variants.map(variant => (
              <VariantCard
                key={variant.style}
                sessionId={activeSessionId}
                variant={variant}
              />
            ))}
          </div>
        )}
        {run.status === 'error' && (
          <div className="whitespace-pre-wrap text-xs text-destructive">
            Error: {run.error ?? 'unknown'}
          </div>
        )}
      </div>
    </DockedRightPanel>,
    document.body
  )
}

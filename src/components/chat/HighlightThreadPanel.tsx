// ============================================================================
// [STRAJK FORK] Floating panel for "Ask about highlighted text" side-discussion.
// ============================================================================
//
// Mounted once in `ChatWindow`. Visibility is driven by Zustand state set by
// `HighlightActionPopover` (when "Ask" is clicked) or by clicking on an
// existing yellow highlight that has a thread.
//
// Closing the panel does NOT cancel the underlying Claude process — the
// thread keeps streaming in the background and is reflected in the store.
// Reopening shows the up-to-date state.

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Loader2, X, Send, Trash2, GripVertical } from 'lucide-react'
import { invoke } from '@/lib/transport'
import { Markdown } from '@/components/ui/markdown'
import {
  useHighlightThreadsStore,
  type HighlightThread,
} from '@/store/highlight-threads-store'

export function HighlightThreadPanel() {
  const target = useHighlightThreadsStore(state => state.activePanelTarget)
  const onClose = useHighlightThreadsStore(state => state.closePanel)
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  // [STRAJK FORK] Dragged position. `null` means "use the selection anchor"
  // (the auto-computed position below). Once the user drags the header it holds
  // an explicit {left, top}. We re-anchor (reset to null) whenever a different
  // highlight opens the panel — see the effect below.
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const dragState = useRef<{
    startX: number
    startY: number
    origLeft: number
    origTop: number
  } | null>(null)

  // Subscribe to the matching thread (if any) so streaming updates re-render.
  const thread = useHighlightThreadsStore(state =>
    target ? state.threads[target.threadId] : undefined
  )

  // Reset draft when a different highlight is opened.
  useEffect(() => {
    if (target?.isNew) {
      setDraft('')
      // Focus the input shortly after mount so the user can type immediately.
      setTimeout(() => inputRef.current?.focus(), 0)
    }
  }, [target?.threadId, target?.isNew])

  // [STRAJK FORK] Re-anchor the panel to the selection whenever a different
  // highlight opens it — a previous drag shouldn't carry over to an unrelated
  // selection somewhere else on screen.
  useEffect(() => {
    setPos(null)
  }, [target?.threadId])

  // [STRAJK FORK] Drag the panel by its header. We read the live bounding rect
  // as the drag origin (rather than `pos`) so the first drag works even while
  // the panel is still at its auto-computed selection anchor, and so resizes
  // are respected. Movement is clamped to the viewport on every frame.
  const handleHeaderMouseDown = useCallback((e: React.MouseEvent) => {
    // Don't hijack clicks on header buttons (close / discard).
    if ((e.target as HTMLElement).closest('button')) return
    const rect = panelRef.current?.getBoundingClientRect()
    if (!rect) return
    e.preventDefault()
    dragState.current = {
      startX: e.clientX,
      startY: e.clientY,
      origLeft: rect.left,
      origTop: rect.top,
    }
    const handleMove = (ev: MouseEvent) => {
      const drag = dragState.current
      if (!drag) return
      const w = panelRef.current?.offsetWidth ?? 0
      const h = panelRef.current?.offsetHeight ?? 0
      const nextLeft = Math.min(
        Math.max(8, drag.origLeft + (ev.clientX - drag.startX)),
        window.innerWidth - w - 8
      )
      const nextTop = Math.min(
        Math.max(8, drag.origTop + (ev.clientY - drag.startY)),
        window.innerHeight - h - 8
      )
      setPos({ left: nextLeft, top: nextTop })
    }
    const handleUp = () => {
      dragState.current = null
      document.removeEventListener('mousemove', handleMove)
      document.removeEventListener('mouseup', handleUp)
    }
    document.addEventListener('mousemove', handleMove)
    document.addEventListener('mouseup', handleUp)
  }, [])

  // Esc closes the panel (does NOT cancel the running thread — by design).
  useEffect(() => {
    if (!target) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [target, onClose])

  // Outside click closes the panel.
  useEffect(() => {
    if (!target) return
    const handleMouseDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    // Slight delay so the click that opened the panel doesn't immediately close it.
    const t = setTimeout(
      () => document.addEventListener('mousedown', handleMouseDown),
      0
    )
    return () => {
      clearTimeout(t)
      document.removeEventListener('mousedown', handleMouseDown)
    }
  }, [target, onClose])

  const handleSubmit = useCallback(async () => {
    if (!target || !draft.trim()) return
    const prompt = draft.trim()

    const store = useHighlightThreadsStore.getState()
    const existing = store.threads[target.threadId]

    // Prior completed turns are sent as conversation history so a follow-up can
    // reference earlier answers. We only include `done` turns — partial /
    // cancelled answers would just confuse the model.
    const history = existing
      ? existing.turns
          .filter(t => t.status === 'done')
          .map(t => ({ prompt: t.prompt, answer: t.answer }))
      : []

    // Optimistically populate the store so the UI flips to "streaming" mode
    // before the Tauri round-trip completes. First question starts the thread;
    // subsequent questions append a follow-up turn.
    if (existing) {
      store.addTurn(target.threadId, prompt)
    } else {
      const newThread: HighlightThread = {
        id: target.threadId,
        sessionId: target.sessionId,
        highlightId: target.highlightId,
        quotedText: target.quotedText,
        messageContext: target.messageContext,
        turns: [{ prompt, answer: '', status: 'streaming' }],
        startedAt: Date.now(),
      }
      store.startThread(newThread)
    }
    setDraft('')

    try {
      await invoke('start_highlight_thread', {
        threadId: target.threadId,
        prompt,
        quotedText: target.quotedText,
        messageContext: target.messageContext,
        history,
      })
    } catch (e) {
      useHighlightThreadsStore.getState().markError(target.threadId, String(e))
    }
  }, [target, draft])

  const handleCancel = useCallback(async () => {
    if (!target) return
    try {
      await invoke('cancel_highlight_thread', { threadId: target.threadId })
    } catch (e) {
      console.warn('Failed to cancel highlight thread:', e)
    }
    useHighlightThreadsStore.getState().markCancelled(target.threadId)
  }, [target])

  const handleRemove = useCallback(() => {
    if (!target) return
    useHighlightThreadsStore.getState().removeThread(target.threadId)
    onClose()
  }, [target, onClose])

  if (!target) return null

  // Default panel size — also acts as the initial size for resizing. The user
  // can drag the bottom-right corner (`resize: both`) to grow/shrink it; the
  // browser writes inline width/height that win over class names on subsequent
  // renders, so the resized size persists across re-renders for as long as
  // the panel is mounted (lost on close — fine for an MVP).
  const PANEL_WIDTH = 460
  const PANEL_HEIGHT = 460
  // Status is driven by the last (most recent / in-flight) turn.
  const lastTurn = thread?.turns[thread.turns.length - 1]
  const isStreaming = lastTurn?.status === 'streaming'
  // Show the input whenever nothing is streaming: a brand-new thread (first
  // question) or after the latest answer settled (follow-up question).
  const showInput = !isStreaming
  // Discard is offered once a thread exists and isn't mid-stream.
  const canDiscard = Boolean(thread) && !isStreaming

  // [STRAJK FORK] Stay compact until there is actual answer text to read.
  // Previously `isInitial = !thread`, which ballooned the panel to full
  // reading height as soon as the user hit Send (optimistic `startThread`),
  // even while only "Thinking…" was shown. Compact covers:
  //   - brand-new panel (no thread yet — quote + input only)
  //   - submitted but still thinking (prompt + "Thinking…" + Cancel)
  // Expand once any turn has streamed answer content (including reopening a
  // finished / multi-turn thread).
  const hasReadableAnswer = Boolean(
    thread?.turns.some(t => t.answer.trim().length > 0)
  )
  const isCompact = !hasReadableAnswer
  const effectiveHeight = isCompact ? 220 : PANEL_HEIGHT
  // Auto-computed selection anchor — used until the user drags the panel, after
  // which `pos` holds the explicit dragged position.
  const anchorLeft = Math.min(
    Math.max(8, target.x - PANEL_WIDTH / 2),
    window.innerWidth - PANEL_WIDTH - 8
  )
  // Show below the selection if there's room, otherwise above.
  const showBelow = target.y + effectiveHeight + 40 < window.innerHeight
  const anchorTop = showBelow
    ? target.y + 28
    : Math.max(8, target.y - effectiveHeight - 8)
  const left = pos?.left ?? anchorLeft
  const top = pos?.top ?? anchorTop

  // [STRAJK FORK] Render through a portal to <body>. The panel is mounted deep
  // inside the messages area, whose ancestors form their own stacking contexts
  // (transform/overflow) — so `z-[90]` only competed *within* that subtree and
  // the sidebar painted over it. Portaling to <body> puts the panel at the top
  // stacking level so z-[90] reliably dominates everything.
  return createPortal(
    <div
      ref={panelRef}
      // z-[90] sits above the sidebar (z-50ish), titlebar (z-[60]), and the
      // shadcn popover/tooltip layer (z-[80]). The panel is anchored to a
      // floating position so we want it to dominate everything visually.
      // `resize` enables the native bottom-right resize handle. CSS resize
      // requires overflow != visible — the inner body has its own scroll
      // container, so we set overflow-hidden on the outer.
      className="fixed z-[90] flex flex-col rounded-lg border border-border bg-popover shadow-xl resize overflow-hidden"
      style={{
        left,
        top,
        width: PANEL_WIDTH,
        // Compact phase (compose + thinking): size to content so the message
        // underneath stays readable. Once answer text arrives: fixed tall
        // reading box that the user can resize.
        height: isCompact ? 'auto' : PANEL_HEIGHT,
        minWidth: 320,
        minHeight: isCompact ? undefined : 240,
        maxWidth: 'calc(100vw - 16px)',
        maxHeight: 'calc(100vh - 16px)',
      }}
      role="dialog"
      aria-label="Ask about highlighted text"
    >
      {/* Header — also the drag handle (cursor-move + onMouseDown). `select-none`
          stops text selection while dragging; buttons opt back into pointer
          semantics and are excluded from the drag in handleHeaderMouseDown. */}
      <div
        onMouseDown={handleHeaderMouseDown}
        className="flex items-center justify-between px-3 py-2 border-b border-border cursor-move select-none"
      >
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <GripVertical className="size-3 text-muted-foreground/50" />
          <span className="size-1.5 rounded-full bg-yellow-500" />
          <span>Ask about selection</span>
          {isStreaming && (
            <Loader2 className="size-3 animate-spin text-muted-foreground" />
          )}
        </div>
        <div className="flex items-center gap-1">
          {canDiscard && (
            <button
              type="button"
              onClick={handleRemove}
              className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-muted cursor-pointer"
              aria-label="Discard thread"
              title="Discard thread"
            >
              <Trash2 className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
            aria-label="Close"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>

      {/* Quoted text — small, dim, single source of context.
          `select-text cursor-text` opts out of the global `user-select: none`
          that `body.native-app` applies. */}
      <div className="px-3 py-2 border-b border-border bg-muted/40">
        <div className="text-[11px] text-muted-foreground italic line-clamp-3 whitespace-pre-wrap break-words select-text cursor-text">
          “{target.quotedText}”
        </div>
      </div>

      {/* Body — only rendered once a thread exists. While still thinking (no
          answer text yet) the panel stays compact so the source message stays
          readable; it expands to the full reading height once answer content
          arrives. Each turn is a Q/A pair; follow-ups append more turns. */}
      {thread && (
        <div
          className={
            isCompact
              ? 'p-3 text-sm select-text cursor-text space-y-3'
              : 'flex-1 overflow-y-auto p-3 text-sm select-text cursor-text space-y-3'
          }
        >
          {thread.turns.map((turn, i) => {
            const isLast = i === thread.turns.length - 1
            const turnStreaming = turn.status === 'streaming'
            return (
              <div
                key={i}
                // Subtle divider between turns so multi-turn threads stay legible.
                className={i > 0 ? 'pt-3 border-t border-border/60' : undefined}
              >
                <div className="text-xs font-medium text-foreground mb-2">
                  {turn.prompt}
                </div>
                {turn.answer && (
                  <div className="text-foreground/90">
                    {/* Reuse the project Markdown renderer (handles GFM, tables,
                        code, etc.). `streaming` tolerates half-arrived markdown
                        like an unclosed code fence. */}
                    <Markdown streaming={turnStreaming}>{turn.answer}</Markdown>
                    {isLast && turnStreaming && (
                      <span className="inline-block w-1 h-4 ml-0.5 align-text-bottom bg-foreground/50 animate-pulse" />
                    )}
                  </div>
                )}
                {!turn.answer && turnStreaming && (
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground italic">
                    <Loader2 className="size-3 animate-spin" />
                    Thinking…
                  </div>
                )}
                {turn.status === 'error' && (
                  <div className="text-xs text-destructive mt-2">
                    Error: {turn.error ?? 'unknown'}
                  </div>
                )}
                {turn.status === 'cancelled' && (
                  <div className="text-xs text-muted-foreground italic mt-2">
                    Cancelled.
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Footer: input or actions */}
      <div className="border-t border-border p-2">
        {showInput && (
          <div className="flex items-end gap-2">
            <textarea
              ref={inputRef}
              value={draft}
              onChange={e => setDraft(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  handleSubmit()
                }
              }}
              placeholder={
                thread
                  ? 'Ask a follow-up… (Enter to send)'
                  : 'Ask… (Enter to send, Shift+Enter for newline)'
              }
              rows={2}
              className="flex-1 resize-none rounded border border-input bg-background px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
            />
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!draft.trim()}
              className="p-1.5 rounded bg-primary text-primary-foreground enabled:hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              aria-label="Send"
            >
              <Send className="size-3.5" />
            </button>
          </div>
        )}
        {isStreaming && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleCancel}
              className="text-xs text-muted-foreground hover:text-destructive px-2 py-1 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}

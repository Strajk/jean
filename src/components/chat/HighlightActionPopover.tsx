import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ClipboardCopy,
  GitBranch,
  Highlighter,
  MessageCirclePlus,
  MessageCircle,
  X,
} from 'lucide-react'
import TurndownService from 'turndown'
import { toast } from 'sonner'
import { useChatStore } from '@/store/chat-store'
import { generateId } from '@/lib/uuid'
import { copyToClipboard } from '@/lib/clipboard'
import { logger } from '@/lib/logger'
import type { TextHighlight } from '@/types/chat'
import { forEachPaintedHighlightRange } from '@/components/chat/text-highlights'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
// [STRAJK FORK] Side-discussion panel coordination.
import { useHighlightThreadsStore } from '@/store/highlight-threads-store'
// [STRAJK FORK] Fork-at-message + quoted selection draft (see xx-fork-session.md).
import { useForkSessionAtMessage } from '@/services/chat'

// [STRAJK FORK] Turndown converts the rendered HTML of a selection back to
// markdown. Configured once at module scope (it's stateless and the cost of
// re-creating it would dwarf actual conversion). Defaults are mostly fine —
// we just opt into fenced code blocks and dash bullets for cleanliness.
const turndownService = new TurndownService({
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
  headingStyle: 'atx',
})
// react-markdown wraps inline code in <code> with no parent <pre>; turndown
// already handles that. Strip <span> wrappers (rehype adds them for syntax
// highlighting) so they don't end up as raw HTML in the output.
turndownService.addRule('stripSpans', {
  filter: ['span'],
  replacement: (content: string) => content,
})

interface HighlightActionPopoverProps {
  sessionId: string
  /** Ref to the scrollable message container */
  containerRef: React.RefObject<HTMLDivElement | null>
}

/**
 * Floating popover that appears when text is selected in a message.
 * Shows a highlighter icon to create a highlight, or an X to remove an existing one.
 */
export function HighlightActionPopover({
  sessionId,
  containerRef,
}: HighlightActionPopoverProps) {
  const [popover, setPopover] = useState<{
    x: number
    y: number
    type: 'add' | 'remove'
    // For 'add': selection info
    messageId?: string
    text?: string
    startOffset?: number
    // For 'remove': highlight to remove
    highlightId?: string
  } | null>(null)

  const popoverRef = useRef<HTMLDivElement>(null)
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // [STRAJK FORK] Shared with the assistant-footer fork button.
  const forkMutation = useForkSessionAtMessage()

  // Cancel any pending dismiss when the mouse enters the popover
  const handlePopoverMouseEnter = useCallback(() => {
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current)
      dismissTimerRef.current = null
    }
  }, [])

  // Start dismiss timer when the mouse leaves the popover
  const handlePopoverMouseLeave = useCallback(() => {
    dismissTimerRef.current = setTimeout(() => {
      setPopover(prev => (prev?.type === 'remove' ? null : prev))
    }, 300)
  }, [])

  // Handle text selection for adding highlights.
  // NOTE: We register the handler unconditionally on `document` and read
  // containerRef.current lazily inside the handler. This avoids a race where
  // the effect runs before ScrollArea mounts (containerRef.current is null)
  // and the handler is never registered.
  useEffect(() => {
    const handleSelectionChange = () => {
      const container = containerRef.current
      if (!container) return

      const selection = window.getSelection()
      if (!selection || selection.isCollapsed || !selection.rangeCount) {
        // Don't dismiss if mouse is over the popover
        if (popoverRef.current?.matches(':hover')) return
        setPopover(null)
        return
      }

      const range = selection.getRangeAt(0)
      if (!range || !container.contains(range.commonAncestorContainer)) {
        return
      }

      // Find the message element containing the selection
      const messageEl = findMessageElement(range.commonAncestorContainer)
      if (!messageEl) return

      const messageId = messageEl.getAttribute('data-message-id')
      if (!messageId) return

      const selectedText = selection.toString().trim()
      if (!selectedText || selectedText.length < 2) return

      // Compute the character offset within the message content
      const startOffset = getTextOffset(
        messageEl,
        range.startContainer,
        range.startOffset
      )

      // Position the popover near the end of the selection (viewport-fixed coords)
      const rect = range.getBoundingClientRect()
      const { x, y } = clampPopoverPosition(rect)

      setPopover({
        x,
        y,
        type: 'add',
        messageId,
        text: selectedText,
        startOffset,
      })
    }

    document.addEventListener('selectionchange', handleSelectionChange)
    return () =>
      document.removeEventListener('selectionchange', handleSelectionChange)
  }, [containerRef, sessionId])

  // Handle mouse enter on existing highlights to show remove button
  useEffect(() => {
    let lastCheck = 0
    const handleMouseMove = (e: MouseEvent) => {
      const container = containerRef.current
      if (!container) return
      // Throttle to ~60fps
      const now = Date.now()
      if (now - lastCheck < 16) return
      lastCheck = now

      // Don't show remove popover when there's an active text selection
      const selection = window.getSelection()
      if (selection && !selection.isCollapsed) return

      const highlights =
        useChatStore.getState().sessionHighlights[sessionId] ?? []
      if (highlights.length === 0) return

      // Check each painted range (yellow / blue ask / teal fork)
      let matched = false
      forEachPaintedHighlightRange(abstractRange => {
        const rects = abstractRange.getClientRects()
        for (const rect of rects) {
          if (
            e.clientX >= rect.left &&
            e.clientX <= rect.right &&
            e.clientY >= rect.top &&
            e.clientY <= rect.bottom
          ) {
            const rangeText = abstractRange.toString()
            const matchingHighlight = highlights.find(h => h.text === rangeText)
            if (!matchingHighlight) continue

            if (dismissTimerRef.current) {
              clearTimeout(dismissTimerRef.current)
              dismissTimerRef.current = null
            }
            const { x, y } = clampPopoverPosition(rect)
            setPopover({
              x,
              y,
              type: 'remove',
              highlightId: matchingHighlight.id,
            })
            matched = true
            return true
          }
        }
      })
      if (matched) return

      // Mouse not over any highlight -- dismiss with grace period
      if (!dismissTimerRef.current) {
        dismissTimerRef.current = setTimeout(() => {
          dismissTimerRef.current = null
          // Re-check: don't dismiss if mouse is now over the popover
          if (popoverRef.current?.matches(':hover')) return
          setPopover(prev => (prev?.type === 'remove' ? null : prev))
        }, 300)
      }
    }

    document.addEventListener('mousemove', handleMouseMove)
    return () => {
      document.removeEventListener('mousemove', handleMouseMove)
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current)
        dismissTimerRef.current = null
      }
    }
  }, [containerRef, sessionId])

  // [STRAJK FORK] Click directly on a highlight that has a thread to open it,
  // without first hovering to reveal the "Open thread" button. Hovering still
  // shows the button (good for discoverability), but a plain click is the
  // faster path most people reach for. Reuses the same range hit-testing the
  // hover handler uses. Ignored when a text selection is in progress (a
  // drag-select ends in a click) so selecting text doesn't pop the thread.
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const container = containerRef.current
      if (!container) return
      // Only clicks landing inside the message scroll area count. The thread
      // panel is portaled to <body>; its controls can geometrically overlap a
      // highlight painted underneath, which would otherwise re-trigger here.
      if (!container.contains(e.target as Node)) return
      const selection = window.getSelection()
      if (selection && !selection.isCollapsed) return

      const highlights =
        useChatStore.getState().sessionHighlights[sessionId] ?? []
      const match = findHighlightAtPoint(highlights, e.clientX, e.clientY)
      if (!match) return

      const tid =
        useHighlightThreadsStore.getState().threadByHighlight[match.id]
      // Highlights without a thread keep their default behaviour (nothing).
      if (!tid) return

      useHighlightThreadsStore.getState().openPanel({
        threadId: tid,
        highlightId: match.id,
        sessionId,
        quotedText: match.text,
        x: e.clientX,
        y: e.clientY,
        isNew: false,
      })
      setPopover(null)
    }

    document.addEventListener('click', handleClick)
    return () => document.removeEventListener('click', handleClick)
  }, [containerRef, sessionId])

  // Dismiss when clicking outside
  useEffect(() => {
    if (!popover) return

    const handleMouseDown = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node)
      ) {
        // Small delay to let selection handlers fire first
        setTimeout(() => {
          const selection = window.getSelection()
          if (!selection || selection.isCollapsed) {
            setPopover(null)
          }
        }, 100)
      }
    }

    document.addEventListener('mousedown', handleMouseDown)
    return () => document.removeEventListener('mousedown', handleMouseDown)
  }, [popover])

  const handleAdd = useCallback(() => {
    if (popover?.type !== 'add' || !popover.messageId || !popover.text) return

    const highlight: TextHighlight = {
      id: generateId(),
      message_id: popover.messageId,
      text: popover.text,
      start_offset: popover.startOffset ?? 0,
    }

    useChatStore.getState().addHighlight(sessionId, highlight)

    // Clear the selection
    window.getSelection()?.removeAllRanges()
    setPopover(null)
  }, [popover, sessionId])

  const handleRemove = useCallback(() => {
    if (popover?.type !== 'remove' || !popover.highlightId) return

    useChatStore.getState().removeHighlight(sessionId, popover.highlightId)
    setPopover(null)
  }, [popover, sessionId])

  // [STRAJK FORK] "Ask about this": create a highlight to anchor the thread,
  // then open the side panel. The highlight serves as a re-entry point for
  // revisiting the thread later (hover -> "Open thread").
  const handleAsk = useCallback(() => {
    if (popover?.type !== 'add' || !popover.messageId || !popover.text) return

    // Pull the rendered message text straight from the DOM. This is what the
    // user sees (post-markdown), and gives Claude full context to disambiguate
    // pronouns / references in the highlighted snippet. Cheap (no chat-store
    // coupling) and consistent with how `useTextHighlights` finds messages.
    const messageEl = containerRef.current?.querySelector(
      `[data-message-id="${popover.messageId}"]`
    )
    const rawContext = messageEl?.textContent?.trim() ?? ''
    // Cap to avoid sending the whole world if someone highlights inside an
    // unusually huge assistant turn. ~8k chars ≈ 2k tokens — generous but bounded.
    const messageContext = rawContext.slice(0, 8000)

    const highlightId = generateId()
    const highlight: TextHighlight = {
      id: highlightId,
      message_id: popover.messageId,
      text: popover.text,
      start_offset: popover.startOffset ?? 0,
      // Blue paint — distinct from a regular yellow annotation.
      kind: 'ask',
    }
    useChatStore.getState().addHighlight(sessionId, highlight)

    useHighlightThreadsStore.getState().openPanel({
      threadId: highlightId, // Reuse highlight id as thread id for 1:1 mapping.
      highlightId,
      sessionId,
      quotedText: popover.text,
      messageContext: messageContext || undefined,
      x: popover.x,
      y: popover.y,
      isNew: true,
    })

    window.getSelection()?.removeAllRanges()
    setPopover(null)
  }, [popover, sessionId, containerRef])

  // [STRAJK FORK] "Fork with selected": branch the session at the message that
  // owns the selection, then drop a markdown blockquote of the selection into
  // the new session's prompt so the user can immediately ask about it without
  // retyping. Fork is only defined for assistant messages (same as the footer
  // GitBranch button); if the selection sits in a user bubble we walk back to
  // the nearest prior assistant message and fork there — the quote still comes
  // from the actual selection. See xx-fork-session.md.
  const handleForkWithSelected = useCallback(() => {
    if (popover?.type !== 'add' || !popover.messageId || !popover.text) return

    const selectedText = popover.text
    const selectedMessageId = popover.messageId
    const selectedStartOffset = popover.startOffset ?? 0
    const quote = toMarkdownQuote(selectedText)

    const messageEl = containerRef.current?.querySelector(
      `[data-message-id="${CSS.escape(popover.messageId)}"]`
    )
    const forkMessageId = resolveForkAssistantMessageId(
      messageEl,
      containerRef.current,
      popover.messageId
    )
    if (!forkMessageId) {
      toast.error('Failed to fork session', {
        description:
          'No assistant message to fork from for this selection. Select text in an assistant reply (or after one exists).',
      })
      return
    }

    const {
      activeWorktreeId,
      activeWorktreePath,
      sessionWorktreeMap,
      worktreePaths,
      setActiveSession,
      setInputDraft,
      addHighlight,
    } = useChatStore.getState()
    const resolvedWorktreeId = sessionWorktreeMap[sessionId] ?? activeWorktreeId
    const resolvedWorktreePath = resolvedWorktreeId
      ? (worktreePaths[resolvedWorktreeId] ??
        (resolvedWorktreeId === activeWorktreeId ? activeWorktreePath : null))
      : null

    if (!resolvedWorktreeId || !resolvedWorktreePath) {
      toast.error('Failed to fork session', {
        description: 'Could not resolve the worktree for this message.',
      })
      return
    }

    logger.info('[fork-with-selected] click', {
      sessionId,
      messageId: popover.messageId,
      forkMessageId,
      selectedLength: selectedText.length,
    })

    forkMutation.mutate(
      {
        worktreeId: resolvedWorktreeId,
        worktreePath: resolvedWorktreePath,
        sourceSessionId: sessionId,
        messageId: forkMessageId,
      },
      {
        onSuccess: forked => {
          // Prefill the draft *before* activating so ChatInput's session-change
          // effect restores a non-empty value rather than racing an empty draft.
          setInputDraft(forked.id, quote)
          // Only paint when the selected bubble is in the kept history.
          // User-bubble selections fork at the prior assistant, so that user
          // message is not copied.
          const origin = forkOriginHighlight({
            id: generateId(),
            selectedMessageId,
            forkMessageId,
            text: selectedText,
            startOffset: selectedStartOffset,
          })
          if (origin) addHighlight(forked.id, origin)
          setActiveSession(resolvedWorktreeId, forked.id)
          logger.info('[fork-with-selected] success', { forkedId: forked.id })
          toast.success('Session forked', {
            description: 'Quoted selection is ready in the prompt.',
          })
        },
      }
    )

    window.getSelection()?.removeAllRanges()
    setPopover(null)
  }, [popover, sessionId, containerRef, forkMutation])

  // [STRAJK FORK] Copy selection as markdown. We can't use `popover.text`
  // (that's already plain text via selection.toString()) — we need the HTML
  // of the selection to recover bold/code/links/etc. Pull it from the live
  // window selection range, then run it through turndown.
  const handleCopyMarkdown = useCallback(async () => {
    if (popover?.type !== 'add') return
    const selection = window.getSelection()
    let markdown = popover.text ?? ''
    if (selection && selection.rangeCount > 0 && !selection.isCollapsed) {
      const range = selection.getRangeAt(0)
      const fragment = range.cloneContents()
      const wrapper = document.createElement('div')
      wrapper.appendChild(fragment)
      const html = wrapper.innerHTML
      try {
        markdown = turndownService.turndown(html).trim()
      } catch (e) {
        // Fall back silently to plain text; markdown extraction is a nice-to-have.
        console.warn('turndown failed, falling back to plain text', e)
      }
    }

    try {
      await copyToClipboard(markdown)
      toast.success('Copied as markdown')
    } catch (e) {
      toast.error(`Copy failed: ${e}`)
    }

    window.getSelection()?.removeAllRanges()
    setPopover(null)
  }, [popover])

  // [STRAJK FORK] Open existing thread anchored to a hovered highlight.
  const handleOpenThread = useCallback(() => {
    if (popover?.type !== 'remove' || !popover.highlightId) return
    const highlights =
      useChatStore.getState().sessionHighlights[sessionId] ?? []
    const hl = highlights.find(h => h.id === popover.highlightId)
    if (!hl) return
    const tid = useHighlightThreadsStore.getState().threadByHighlight[hl.id]
    if (!tid) return
    useHighlightThreadsStore.getState().openPanel({
      threadId: tid,
      highlightId: hl.id,
      sessionId,
      quotedText: hl.text,
      x: popover.x,
      y: popover.y,
      isNew: false,
    })
    setPopover(null)
  }, [popover, sessionId])

  // Subscribe so we re-render when a thread appears/disappears for the
  // currently hovered highlight (controls visibility of "Open thread" button).
  const hoveredHasThread = useHighlightThreadsStore(state =>
    popover?.type === 'remove' && popover.highlightId
      ? Boolean(state.threadByHighlight[popover.highlightId])
      : false
  )

  if (!popover) return null

  // [STRAJK FORK] One shared chrome (border/shadow/radius) with flush icon
  // buttons instead of four separate floating pills. Four solid colored chips
  // looked noisy and ate horizontal space; a segmented toolbar keeps color
  // identity on the icons while reading as a single control. Outer wrapper
  // owns radius + overflow clip so Tooltip wrappers don't break first/last
  // rounding.
  const segmentBtn =
    'inline-flex items-center justify-center size-7 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed'

  return (
    <div
      ref={popoverRef}
      className="fixed z-50"
      style={{
        left: popover.x,
        top: popover.y,
      }}
      onMouseEnter={handlePopoverMouseEnter}
      onMouseLeave={handlePopoverMouseLeave}
    >
      <div className="flex items-center overflow-hidden rounded-md border border-border bg-popover shadow-md divide-x divide-border">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={popover.type === 'add' ? handleAdd : handleRemove}
              className={`${segmentBtn} ${
                popover.type === 'remove'
                  ? 'text-destructive hover:bg-destructive/10'
                  : 'text-yellow-600 hover:bg-yellow-500/15 dark:text-yellow-400'
              }`}
            >
              {popover.type === 'remove' ? (
                <X className="size-3.5" />
              ) : (
                <Highlighter className="size-3.5" />
              )}
            </button>
          </TooltipTrigger>
          <TooltipContent>
            {popover.type === 'remove' ? 'Remove highlight' : 'Highlight text'}
          </TooltipContent>
        </Tooltip>

        {/* [STRAJK FORK] Side-discussion + fork-with-selected entry points. */}
        {popover.type === 'add' && (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={handleAsk}
                  className={`${segmentBtn} text-blue-600 hover:bg-blue-500/15 dark:text-blue-400`}
                >
                  <MessageCirclePlus className="size-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent>Ask about this</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={handleForkWithSelected}
                  disabled={forkMutation.isPending}
                  aria-label="Fork with selected"
                  className={`${segmentBtn} text-emerald-600 hover:bg-emerald-500/15 dark:text-emerald-400`}
                >
                  <GitBranch className="size-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                Fork with selected — branch here and quote selection in the
                prompt
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={handleCopyMarkdown}
                  className={`${segmentBtn} text-muted-foreground hover:bg-muted hover:text-foreground`}
                >
                  <ClipboardCopy className="size-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent>Copy as markdown</TooltipContent>
            </Tooltip>
          </>
        )}
        {popover.type === 'remove' && hoveredHasThread && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={handleOpenThread}
                className={`${segmentBtn} text-blue-600 hover:bg-blue-500/15 dark:text-blue-400`}
              >
                <MessageCircle className="size-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Open thread</TooltipContent>
          </Tooltip>
        )}
      </div>
    </div>
  )
}

/**
 * [STRAJK FORK] Clamp the action-popover anchor position to stay inside the
 * viewport. The popover renders right of `x` and 32px above `rect.top`, so:
 *   - `x` must leave room for ~POPOVER_WIDTH on the right.
 *   - `y` must leave room above; if the selection is at the very top of the
 *     viewport, flip the popover to BELOW the selection instead.
 */
function clampPopoverPosition(rect: {
  top: number
  bottom: number
  right: number
}): { x: number; y: number } {
  // Condensed segmented toolbar: 4 × 28px segments, shared chrome (no gaps).
  // (Highlight / Ask / Fork with selected / Copy as markdown)
  const POPOVER_WIDTH = 112
  const POPOVER_HEIGHT = 28
  const MARGIN = 8

  const x = Math.max(
    MARGIN,
    Math.min(rect.right, window.innerWidth - POPOVER_WIDTH - MARGIN)
  )

  // Prefer above the selection, but flip below if there isn't 32px of space.
  const aboveY = rect.top - POPOVER_HEIGHT
  const y =
    aboveY < MARGIN
      ? Math.min(rect.bottom + 4, window.innerHeight - POPOVER_HEIGHT - MARGIN)
      : aboveY

  return { x, y }
}

/**
 * [STRAJK FORK] Hit-test the user's painted highlights against a viewport
 * point. Highlights live in the CSS Custom Highlight API (no DOM nodes to
 * attach listeners to), so we walk the painted ranges' client rects and match
 * by text. Returns the TextHighlight under the point, or null.
 */
function findHighlightAtPoint(
  highlights: TextHighlight[],
  clientX: number,
  clientY: number
): TextHighlight | null {
  if (highlights.length === 0) return null
  let match: TextHighlight | null = null
  forEachPaintedHighlightRange(abstractRange => {
    for (const rect of abstractRange.getClientRects()) {
      if (
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      ) {
        const rangeText = abstractRange.toString()
        const found = highlights.find(h => h.text === rangeText)
        if (found) {
          match = found
          return true
        }
      }
    }
  })
  return match
}

/** Walk up the DOM to find the nearest element with data-message-id */
function findMessageElement(node: Node): Element | null {
  let current: Node | null = node
  while (current) {
    if (current instanceof Element && current.hasAttribute('data-message-id')) {
      return current
    }
    current = current.parentNode
  }
  return null
}

/**
 * [STRAJK FORK] Format selected text as a markdown blockquote ending with a
 * trailing newline so the caret lands on a blank line ready for the user's
 * question. Multi-line selections get `> ` on every line (standard MD quote).
 */
/** Teal origin mark only when the selected message is the fork cut point. */
export function forkOriginHighlight({
  id,
  selectedMessageId,
  forkMessageId,
  text,
  startOffset,
}: {
  id: string
  selectedMessageId: string
  forkMessageId: string
  text: string
  startOffset: number
}): TextHighlight | null {
  if (selectedMessageId !== forkMessageId) return null
  return {
    id,
    message_id: selectedMessageId,
    text,
    start_offset: startOffset,
    kind: 'fork',
  }
}

export function toMarkdownQuote(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trimEnd()
  // Whitespace-only selections still produce a quote scaffold + trailing newline
  // so the prompt is ready for typing (same as empty).
  if (!normalized.trim()) return '> \n'
  const quoted = normalized
    .split('\n')
    .map(line => `> ${line}`)
    .join('\n')
  return `${quoted}\n`
}

/**
 * [STRAJK FORK] Resolve which assistant message id `fork_session_at_message`
 * should use for a selection. The backend only forks on assistant_message_id.
 * Selection in an assistant bubble → that id. Selection in a user bubble →
 * walk preceding `[data-message-id]` nodes for the nearest assistant.
 * When role attrs are missing (shouldn't happen after MessageItem ships
 * data-message-role), fall back to the selected message id and let the
 * backend reject if it isn't an assistant run.
 */
export function resolveForkAssistantMessageId(
  messageEl: Element | null | undefined,
  container: Element | null | undefined,
  fallbackMessageId: string
): string | null {
  const role = messageEl?.getAttribute('data-message-role')
  if (role === 'assistant') {
    return messageEl?.getAttribute('data-message-id') ?? fallbackMessageId
  }

  if (role === 'user' && container && messageEl) {
    const all = Array.from(container.querySelectorAll('[data-message-id]'))
    const idx = all.indexOf(messageEl)
    for (let i = idx - 1; i >= 0; i--) {
      const el = all[i]
      if (el?.getAttribute('data-message-role') === 'assistant') {
        return el.getAttribute('data-message-id')
      }
    }
    // First turn / no prior assistant — nothing valid to fork from.
    return null
  }

  // Unknown role (missing attr): keep the selected id; backend validates.
  return fallbackMessageId
}

/** Compute the text offset of a position within a message element */
function getTextOffset(
  container: Element,
  targetNode: Node,
  targetOffset: number
): number {
  const walker = document.createTreeWalker(
    container,
    NodeFilter.SHOW_TEXT,
    null
  )

  let offset = 0
  let node: Text | null
  while ((node = walker.nextNode() as Text | null)) {
    if (node === targetNode) {
      return offset + targetOffset
    }
    offset += node.textContent?.length ?? 0
  }
  return offset
}

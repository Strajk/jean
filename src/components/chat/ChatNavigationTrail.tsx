// [strajk-fork] Left-edge navigation trail for long chat sessions, plus the
// prev/next-user-message keyboard jumps. See xx-chat-message-navigation.md.
//
// Renders one faint tick per user prompt down the left edge of the message
// area. The tick for the prompt currently in view is highlighted; clicking a
// tick (or firing the jump-user-message shortcut) scrolls that prompt to the
// top via the message list's existing scroll primitive. Hovering a tick shows
// a preview of the prompt and the reply that followed.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useUIStore } from '@/store/ui-store'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { Kbd } from '@/components/ui/kbd'
import { usePreferences } from '@/services/preferences'
import { useIsMobile } from '@/hooks/use-mobile'
import { DEFAULT_KEYBINDINGS, formatShortcutDisplay } from '@/types/keybindings'
import type { ChatMessage } from '@/types/chat'
import type { VirtualizedMessageListHandle } from './VirtualizedMessageList'
import { adjacentNavIndex, buildNavNodes } from './chat-nav-utils'

/** Within this many px of the bottom, the last prompt is treated as current. */
const BOTTOM_THRESHOLD_PX = 100

interface ChatNavigationTrailProps {
  /** The message array actually rendered by the active list (normal/compact). */
  messages: ChatMessage[]
  /** Handle to the message list's scroll-to-index primitive. */
  listRef: React.RefObject<VirtualizedMessageListHandle | null>
  /** The scroll viewport element (ScrollArea viewport). */
  scrollViewportRef: React.RefObject<HTMLDivElement | null>
  /** True when this trail belongs to the session modal surface. */
  isModal?: boolean
}

export function ChatNavigationTrail({
  messages,
  listRef,
  scrollViewportRef,
  isModal = false,
}: ChatNavigationTrailProps) {
  const nodes = useMemo(() => buildNavNodes(messages), [messages])
  // Only the prompt count (not the array identity, which churns every streaming
  // chunk) should retrigger active-highlight recomputation.
  const nodeCount = nodes.length
  const [activeIndex, setActiveIndex] = useState(-1)

  // Refs so the (window-scoped) keyboard handler stays subscribed without
  // re-binding on every scroll-driven active-index change.
  const nodesRef = useRef(nodes)
  const activeIndexRef = useRef(activeIndex)
  useEffect(() => {
    nodesRef.current = nodes
    activeIndexRef.current = activeIndex
  }, [nodes, activeIndex])

  // Briefly flash a message so you can spot where a jump landed. Retries a few
  // times because scrollToIndex may expand the lazy window on a later frame, so
  // an off-window target's anchor isn't in the DOM immediately.
  const flashMessage = useCallback(
    (id: string) => {
      const viewport = scrollViewportRef.current
      if (!viewport) return
      let tries = 0
      const attempt = () => {
        // Flash the bubble, not the whole row. For a user prompt the id sits on
        // a wrapper (copy button + bubble); the bubble is its last child, so the
        // ring hugs the bubble. Fall back to the wrapper if there's no child.
        const container = viewport.querySelector<HTMLElement>(
          `[data-message-id="${CSS.escape(id)}"]`
        )
        const el =
          (container?.lastElementChild as HTMLElement | null) ?? container
        if (el) {
          // Restart the animation if the same message is jumped to again.
          el.classList.remove('jean-nav-flash')
          void el.offsetWidth
          el.classList.add('jean-nav-flash')
          window.setTimeout(() => el.classList.remove('jean-nav-flash'), 1300)
          return
        }
        if (tries++ < 5) window.setTimeout(attempt, 60)
      }
      requestAnimationFrame(attempt)
    },
    [scrollViewportRef]
  )

  const jumpTo = useCallback(
    (index: number) => {
      listRef.current?.scrollToIndex(index, { align: 'start' })
      // Reflect the target immediately so the highlight tracks the click even
      // before the smooth scroll settles and the scroll handler catches up.
      setActiveIndex(index)
      const id = nodesRef.current.find(n => n.index === index)?.id
      if (id) flashMessage(id)
    },
    [listRef, flashMessage]
  )

  // Move to the prev/next user prompt relative to the current one. Shared by
  // the keyboard shortcut and the trail's up/down buttons. A "next" past the
  // last prompt scrolls to the bottom so the newest reply / streaming output
  // (which live below the last prompt) stay reachable.
  const go = useCallback(
    (direction: 'prev' | 'next') => {
      const target = adjacentNavIndex(
        nodesRef.current,
        activeIndexRef.current,
        direction
      )
      if (target != null) {
        jumpTo(target)
      } else if (direction === 'next') {
        const viewport = scrollViewportRef.current
        viewport?.scrollTo({ top: viewport.scrollHeight, behavior: 'smooth' })
      }
    },
    [jumpTo, scrollViewportRef]
  )

  // Determine which prompt is "current": the last user prompt whose top has
  // passed the reading line (~30% down the viewport). Prompts windowed out
  // above the lazy list count as passed; prompts below the reading line / not
  // yet rendered stop the scan.
  //
  // Reads nodesRef.current (not the `nodes` closure) and is stable across
  // renders, so the scroll listener below never rebinds — during streaming the
  // `messages` array (and thus `nodes`) gets a new reference on every chunk,
  // and rebinding + re-querying the DOM per chunk would be needless work in a
  // long session.
  const computeActive = useCallback(() => {
    const viewport = scrollViewportRef.current
    const currentNodes = nodesRef.current
    const firstNode = currentNodes[0]
    if (!viewport || !firstNode) return
    const range = listRef.current?.getVisibleRange() ?? null
    const vpRect = viewport.getBoundingClientRect()
    const readingLine = vpRect.top + vpRect.height * 0.3
    let active = firstNode.index
    for (const node of currentNodes) {
      // Cheap check first: a prompt windowed out above the lazy list is already
      // scrolled past, so mark it active without touching the DOM.
      if (range && node.index < range.start) {
        active = node.index
        continue
      }
      const el = viewport.querySelector<HTMLElement>(
        `[data-message-anchor-id="${CSS.escape(node.id)}"]`
      )
      if (el && el.getBoundingClientRect().top <= readingLine) {
        active = node.index
      } else {
        break
      }
    }
    // Scrollspy "last section" fix: the final prompt's top can't be pulled
    // above the reading line once you hit the bottom (unless its reply is very
    // tall), so it would never highlight. When the viewport is at/near the
    // bottom, force the last prompt active regardless of the reading line.
    const distanceFromBottom =
      viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
    if (distanceFromBottom <= BOTTOM_THRESHOLD_PX) {
      active = currentNodes[currentNodes.length - 1]?.index ?? active
    }
    setActiveIndex(prev => (prev === active ? prev : active))
  }, [listRef, scrollViewportRef])

  // Attach the scroll listener once (stable deps); it survives streaming.
  useEffect(() => {
    const viewport = scrollViewportRef.current
    if (!viewport) return
    let raf = 0
    const schedule = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        computeActive()
      })
    }
    schedule()
    viewport.addEventListener('scroll', schedule, { passive: true })
    // A streaming reply growing, the window resizing, or images finishing load
    // all shift prompt positions without firing a scroll event. Observe the
    // viewport and its content wrapper so the highlight keeps up.
    const ro = new ResizeObserver(schedule)
    ro.observe(viewport)
    if (viewport.firstElementChild) ro.observe(viewport.firstElementChild)
    return () => {
      viewport.removeEventListener('scroll', schedule)
      ro.disconnect()
      if (raf) cancelAnimationFrame(raf)
    }
  }, [computeActive, scrollViewportRef])

  // Refresh the highlight when a prompt is added/removed (nodeCount changes),
  // without rebinding the scroll listener on every streaming chunk. The
  // nodesRef sync effect above runs first, so computeActive sees fresh nodes.
  useEffect(() => {
    computeActive()
  }, [nodeCount, computeActive])

  // Prev/next-user-message keyboard shortcuts, dispatched as window events by
  // the keybinding handler. Guarded so a background surface (main window behind
  // the open session modal) doesn't also scroll.
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ direction: 'prev' | 'next' }>).detail
      if (!detail) return
      if (!isModal && useUIStore.getState().sessionChatModalOpen) return
      go(detail.direction)
    }
    window.addEventListener('jump-user-message', handler)
    return () => window.removeEventListener('jump-user-message', handler)
  }, [isModal, go])

  // Resolve the (possibly user-remapped) shortcut labels for the button
  // tooltips. Hide the Kbd hint on mobile — no keyboard there — but keep the
  // buttons themselves (tap works everywhere). See CLAUDE.local.md
  // "Keyboard Affordances in Web/Mobile".
  const { data: preferences } = usePreferences()
  const isMobile = useIsMobile()
  const prevShortcut = formatShortcutDisplay(
    preferences?.keybindings?.jump_prev_user_message ??
      DEFAULT_KEYBINDINGS.jump_prev_user_message
  )
  const nextShortcut = formatShortcutDisplay(
    preferences?.keybindings?.jump_next_user_message ??
      DEFAULT_KEYBINDINGS.jump_next_user_message
  )
  const atFirst = nodes[0] !== undefined && activeIndex === nodes[0].index

  // Show the trail with even a single user prompt. A one-prompt chat with a
  // long response still benefits: the tick + shortcuts let you jump back to the
  // prompt or (via "next") down to the bottom of the response, and the jump
  // still flashes the message. Only a prompt-less session has nothing to point
  // at, so that's the only case we hide.
  if (nodes.length === 0) return null

  return (
    <div
      className="absolute top-1/2 left-0 z-20 flex max-h-[85%] -translate-y-1/2 flex-col items-start gap-1 py-2 pr-2 pl-1 opacity-30 transition-opacity hover:opacity-100"
      aria-label="Chat navigation trail"
    >
      <Tooltip delayDuration={150}>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label="Previous message"
            disabled={atFirst}
            onClick={() => go('prev')}
            className="flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground/50 transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
          >
            <ChevronUp className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right" className="flex items-center gap-1.5">
          Previous message
          {!isMobile && <Kbd>{prevShortcut}</Kbd>}
        </TooltipContent>
      </Tooltip>

      <div className="scrollbar-hide flex min-h-0 flex-col items-start gap-1.5 overflow-y-auto">
        {nodes.map((node, i) => {
          const isActive = node.index === activeIndex
          return (
            <Tooltip key={node.id} delayDuration={150}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={`Jump to message ${i + 1}`}
                  aria-current={isActive ? 'true' : undefined}
                  onClick={() => jumpTo(node.index)}
                  className="group flex shrink-0 items-center py-0.5"
                >
                  <span
                    className={cn(
                      'block h-1.5 rounded-full transition-all',
                      isActive
                        ? 'w-3.5 bg-primary'
                        : 'w-2.5 bg-muted-foreground/40 group-hover:bg-muted-foreground/70'
                    )}
                  />
                </button>
              </TooltipTrigger>
              <TooltipContent
                side="right"
                align="center"
                className="max-w-sm space-y-1 text-left whitespace-normal"
              >
                <div className="line-clamp-1 font-medium">
                  {node.userPreview || '(empty prompt)'}
                </div>
                {node.assistantPreview && (
                  <div className="line-clamp-3 whitespace-pre-line text-muted-foreground">
                    {node.assistantPreview}
                  </div>
                )}
              </TooltipContent>
            </Tooltip>
          )
        })}
      </div>

      <Tooltip delayDuration={150}>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label="Next message"
            onClick={() => go('next')}
            className="flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground/50 transition-colors hover:text-foreground"
          >
            <ChevronDown className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right" className="flex items-center gap-1.5">
          Next message
          {!isMobile && <Kbd>{nextShortcut}</Kbd>}
        </TooltipContent>
      </Tooltip>
    </div>
  )
}

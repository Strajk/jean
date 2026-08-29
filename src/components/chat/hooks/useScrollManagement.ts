import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import type { RefObject } from 'react'
import type { VirtualizedMessageListHandle } from '../VirtualizedMessageList'
import type { ChatMessage } from '@/types/chat'
import {
  getDefaultVisibleCount,
  getSessionScrollState,
  saveSessionScrollState,
  updateSessionScrollState,
} from '../session-scroll-state'

interface UseScrollManagementOptions {
  /** Messages array for finding findings index */
  messages: ChatMessage[] | undefined
  /** Ref to virtualized list for scrolling to specific message index */
  virtualizedListRef: RefObject<VirtualizedMessageListHandle | null>
  /**
   * Session whose transcript is currently displayed (deferred session id).
   * Used as the key for per-session scroll restoration (issue #594).
   */
  activeSessionId: string | null | undefined
  /**
   * False while the message list is unmounted (session switch loading
   * placeholder, initial load). Prevents saving a zero scrollTop from the
   * short "Loading..." content over a real snapshot.
   */
  contentReady?: boolean
}

interface UseScrollManagementReturn {
  /** Ref for ScrollArea viewport */
  scrollViewportRef: RefObject<HTMLDivElement | null>
  /**
   * Bottom-button signal. True when the user is following the tail, or when
   * the transcript does not overflow. Never used to re-arm follow.
   */
  isAtBottom: boolean
  /** Whether findings are visible in viewport */
  areFindingsVisible: boolean
  /** Set following and pin to the tail. Pass `true` for instant (no animation). */
  scrollToBottom: (instant?: boolean) => void
  /** Set following without performing a physical scroll. ResizeObserver pins. */
  markAtBottom: () => void
  /** Scroll to findings element */
  scrollToFindings: () => void
  /** Handler for onScroll event */
  handleScroll: (e: React.UIEvent<HTMLDivElement>) => void
  /** Begin a user-initiated keyboard scroll: mute intent updates during animation */
  beginKeyboardScroll: () => void
  /** End a user-initiated keyboard scroll: unblocks handleScroll updates */
  endKeyboardScroll: () => void
}

const SCROLL_EPSILON_PX = 2
/** Cap deferred non-tail restores so an unreachable scrollTop cannot latch forever. */
const MAX_PENDING_RESTORE_ATTEMPTS = 20
/** Re-check a still-pending restore when ResizeObserver goes quiet (history trim, etc.). */
const PENDING_RESTORE_RETRY_MS = 50

function hasScrollableOverflow(viewport: HTMLDivElement) {
  return viewport.scrollHeight - viewport.clientHeight > SCROLL_EPSILON_PX
}

function isViewportAtBottom(viewport: HTMLDivElement) {
  return (
    viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <=
    SCROLL_EPSILON_PX
  )
}

function scrollToTail(viewport: HTMLDivElement) {
  viewport.scrollTop = viewport.scrollHeight
}

export function useScrollManagement({
  messages,
  virtualizedListRef,
  activeSessionId,
  contentReady = true,
}: UseScrollManagementOptions): UseScrollManagementReturn {
  const scrollViewportRef = useRef<HTMLDivElement>(null)

  const [isAtBottom, setIsAtBottom] = useState(true)
  const isFollowingTailRef = useRef(true)
  const muteScrollIntentRef = useRef(false)
  const [areFindingsVisible, setAreFindingsVisible] = useState(true)
  const lastScrollTopRef = useRef(0)
  const touchStartYRef = useRef<number | null>(null)
  const lastKnownScrollRef = useRef({
    sessionId: activeSessionId ?? '',
    scrollTop: 0,
    isFollowingTail: true,
  })
  const prevSessionIdRef = useRef<string | null | undefined>(activeSessionId)
  const pendingRestoreRef = useRef(false)
  const pendingRestoreAttemptsRef = useRef(0)
  const pendingRestoreRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  )
  const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearPendingRestoreRetry = useCallback(() => {
    if (pendingRestoreRetryTimerRef.current != null) {
      clearTimeout(pendingRestoreRetryTimerRef.current)
      pendingRestoreRetryTimerRef.current = null
    }
  }, [])

  const persistCurrentSessionScroll = useCallback(
    (sessionId: string | null | undefined) => {
      if (!sessionId) return
      const known = lastKnownScrollRef.current
      if (known.sessionId === sessionId) {
        saveSessionScrollState(sessionId, {
          scrollTop: known.scrollTop,
          isFollowingTail: known.isFollowingTail,
          visibleCount:
            getSessionScrollState(sessionId)?.visibleCount ??
            getDefaultVisibleCount(),
        })
      }
    },
    []
  )

  const rememberScroll = useCallback(
    (scrollTop: number, isFollowingTail: boolean) => {
      const sessionId = activeSessionId
      if (!sessionId || !contentReady) return
      lastKnownScrollRef.current = {
        sessionId,
        scrollTop,
        isFollowingTail,
      }
      updateSessionScrollState(sessionId, { scrollTop, isFollowingTail })
    },
    [activeSessionId, contentReady]
  )

  const syncBottomButton = useCallback(
    (viewport: HTMLDivElement | null) => {
      const hideButton =
        isFollowingTailRef.current ||
        !viewport ||
        !hasScrollableOverflow(viewport)
      setIsAtBottom(prev => (prev === hideButton ? prev : hideButton))
    },
    []
  )

  const stopFollowingTail = useCallback(() => {
    isFollowingTailRef.current = false
    const viewport = scrollViewportRef.current
    if (viewport) {
      lastScrollTopRef.current = viewport.scrollTop
    }
    rememberScroll(
      viewport?.scrollTop ?? lastKnownScrollRef.current.scrollTop,
      false
    )
    syncBottomButton(viewport)
  }, [rememberScroll, syncBottomButton])

  const armFollow = useCallback(
    (pin: boolean) => {
      isFollowingTailRef.current = true
      pendingRestoreRef.current = false
      const viewport = scrollViewportRef.current
      if (pin && viewport) {
        scrollToTail(viewport)
        lastScrollTopRef.current = viewport.scrollTop
      }
      rememberScroll(
        viewport?.scrollTop ?? lastKnownScrollRef.current.scrollTop,
        true
      )
      syncBottomButton(viewport)
    },
    [rememberScroll, syncBottomButton]
  )

  useEffect(() => {
    return () => {
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current)
      }
    }
  }, [])

  useEffect(() => {
    const viewport = scrollViewportRef.current
    if (!viewport) return

    let currentTarget: Element | null = null
    let disposed = false

    const intersectionObs = new IntersectionObserver(
      entries => {
        if (disposed) return
        for (const entry of entries) {
          setAreFindingsVisible(entry.isIntersecting)
        }
      },
      { root: viewport, threshold: 0 }
    )

    const mutationObs = new MutationObserver(() => {
      if (disposed) return
      const el = viewport.querySelector('[data-review-findings="unfixed"]')
      if (el === currentTarget) return
      if (currentTarget) intersectionObs.unobserve(currentTarget)
      currentTarget = el
      if (el) {
        intersectionObs.observe(el)
      } else {
        setAreFindingsVisible(true)
      }
    })

    mutationObs.observe(viewport, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-review-findings'],
    })
    const initialEl = viewport.querySelector('[data-review-findings="unfixed"]')
    if (initialEl) {
      currentTarget = initialEl
      intersectionObs.observe(initialEl)
    } else {
      setAreFindingsVisible(true)
    }

    return () => {
      disposed = true
      intersectionObs.disconnect()
      mutationObs.disconnect()
      currentTarget = null
    }
  }, [])

  useEffect(() => {
    const viewport = scrollViewportRef.current
    if (!viewport) return

    const handleWheel = (e: WheelEvent) => {
      if (e.deltaY < 0 && hasScrollableOverflow(viewport)) {
        stopFollowingTail()
      }
    }

    viewport.addEventListener('wheel', handleWheel, { passive: true })
    return () => viewport.removeEventListener('wheel', handleWheel)
  }, [stopFollowingTail])

  useEffect(() => {
    const viewport = scrollViewportRef.current
    if (!viewport) return

    const handleTouchStart = (e: TouchEvent) => {
      touchStartYRef.current = e.touches[0]?.clientY ?? null
    }

    const handleTouchMove = (e: TouchEvent) => {
      if (!hasScrollableOverflow(viewport)) return
      const startY = touchStartYRef.current
      const currentY = e.touches[0]?.clientY
      if (startY == null || currentY == null) return
      if (currentY - startY > 4) {
        stopFollowingTail()
      }
    }

    const handleTouchEnd = () => {
      touchStartYRef.current = null
    }

    viewport.addEventListener('touchstart', handleTouchStart, { passive: true })
    viewport.addEventListener('touchmove', handleTouchMove, { passive: true })
    viewport.addEventListener('touchend', handleTouchEnd, { passive: true })
    viewport.addEventListener('touchcancel', handleTouchEnd, { passive: true })
    return () => {
      viewport.removeEventListener('touchstart', handleTouchStart)
      viewport.removeEventListener('touchmove', handleTouchMove)
      viewport.removeEventListener('touchend', handleTouchEnd)
      viewport.removeEventListener('touchcancel', handleTouchEnd)
    }
  }, [stopFollowingTail])

  const applySessionScrollState = useCallback(
    (sessionId: string | null | undefined) => {
      const viewport = scrollViewportRef.current
      if (!viewport) return

      const saved = sessionId ? getSessionScrollState(sessionId) : undefined

      if (!saved || saved.isFollowingTail) {
        isFollowingTailRef.current = true
        scrollToTail(viewport)
        lastScrollTopRef.current = viewport.scrollTop
        if (sessionId) {
          lastKnownScrollRef.current = {
            sessionId,
            scrollTop: viewport.scrollTop,
            isFollowingTail: true,
          }
        }
        pendingRestoreRef.current = false
        pendingRestoreAttemptsRef.current = 0
        clearPendingRestoreRetry()
        syncBottomButton(viewport)
        return
      }

      isFollowingTailRef.current = false

      const maxScroll = Math.max(0, viewport.scrollHeight - viewport.clientHeight)
      const targetTop = Math.min(Math.max(0, saved.scrollTop), maxScroll)
      viewport.scrollTop = targetTop
      lastScrollTopRef.current = targetTop
      lastKnownScrollRef.current = {
        sessionId: sessionId ?? '',
        scrollTop: targetTop,
        isFollowingTail: false,
      }

      if (!hasScrollableOverflow(viewport)) {
        pendingRestoreRef.current = true
      } else if (
        saved.scrollTop > 0 &&
        maxScroll < saved.scrollTop - SCROLL_EPSILON_PX
      ) {
        pendingRestoreRef.current = true
      } else {
        pendingRestoreRef.current = false
        pendingRestoreAttemptsRef.current = 0
        clearPendingRestoreRetry()
      }
      syncBottomButton(viewport)
    },
    [clearPendingRestoreRetry, syncBottomButton]
  )

  const onViewportSizeChange = useEffectEvent(function onViewportSizeChange() {
    const viewport = scrollViewportRef.current
    if (!viewport) return

    if (pendingRestoreRef.current && contentReady && activeSessionId) {
      if (pendingRestoreAttemptsRef.current < MAX_PENDING_RESTORE_ATTEMPTS) {
        pendingRestoreAttemptsRef.current += 1
        applySessionScrollState(activeSessionId)
        if (pendingRestoreRef.current) {
          clearPendingRestoreRetry()
          pendingRestoreRetryTimerRef.current = setTimeout(() => {
            pendingRestoreRetryTimerRef.current = null
            onViewportSizeChange()
          }, PENDING_RESTORE_RETRY_MS)
          return
        }
        clearPendingRestoreRetry()
        pendingRestoreAttemptsRef.current = 0
        return
      }
      clearPendingRestoreRetry()
      pendingRestoreRef.current = false
      pendingRestoreAttemptsRef.current = 0
      syncBottomButton(viewport)
      return
    }

    if (isFollowingTailRef.current) {
      scrollToTail(viewport)
      lastScrollTopRef.current = viewport.scrollTop
      rememberScroll(viewport.scrollTop, true)
    }
    syncBottomButton(viewport)
  })

  useEffect(() => {
    const viewport = scrollViewportRef.current
    if (!viewport) return

    let rafId = 0
    const syncViewportSize = () => {
      cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(() => {
        onViewportSizeChange()
      })
    }

    syncViewportSize()

    const observer = new ResizeObserver(syncViewportSize)
    observer.observe(viewport)
    if (viewport.firstElementChild) {
      observer.observe(viewport.firstElementChild)
    }

    return () => {
      cancelAnimationFrame(rafId)
      clearPendingRestoreRetry()
      observer.disconnect()
    }
  }, [clearPendingRestoreRetry])

  useLayoutEffect(() => {
    const prevSessionId = prevSessionIdRef.current
    if (prevSessionId && prevSessionId !== activeSessionId) {
      persistCurrentSessionScroll(prevSessionId)
    }
    prevSessionIdRef.current = activeSessionId

    clearPendingRestoreRetry()
    pendingRestoreAttemptsRef.current = 0

    if (!activeSessionId) return

    const saved = getSessionScrollState(activeSessionId)
    pendingRestoreRef.current = Boolean(saved && !saved.isFollowingTail)

    if (contentReady) {
      applySessionScrollState(activeSessionId)
    } else if (!saved || saved.isFollowingTail) {
      isFollowingTailRef.current = true
      setIsAtBottom(true)
    } else {
      isFollowingTailRef.current = false
      setIsAtBottom(false)
    }
  }, [
    activeSessionId,
    contentReady,
    applySessionScrollState,
    persistCurrentSessionScroll,
    clearPendingRestoreRetry,
  ])

  const prevMessageLengthRef = useRef(messages?.length ?? 0)
  const prevContentReadyRef = useRef(contentReady)
  useLayoutEffect(() => {
    const currentLength = messages?.length ?? 0
    const prevLength = prevMessageLengthRef.current
    prevMessageLengthRef.current = currentLength

    const becameReady = contentReady && !prevContentReadyRef.current
    prevContentReadyRef.current = contentReady

    if (!contentReady || !activeSessionId) return

    const messagesJustLoaded = prevLength === 0 && currentLength > 0
    if (becameReady || messagesJustLoaded || pendingRestoreRef.current) {
      applySessionScrollState(activeSessionId)
    }
  }, [contentReady, messages?.length, activeSessionId, applySessionScrollState])

  const handleScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      if (muteScrollIntentRef.current) return
      if (!contentReady) return

      const target = e.target as HTMLDivElement
      const previousScrollTop = lastScrollTopRef.current
      lastScrollTopRef.current = target.scrollTop
      const overflow = hasScrollableOverflow(target)

      if (overflow && target.scrollTop < previousScrollTop - SCROLL_EPSILON_PX) {
        isFollowingTailRef.current = false
      } else if (overflow && isViewportAtBottom(target)) {
        isFollowingTailRef.current = true
        pendingRestoreRef.current = false
      }

      rememberScroll(target.scrollTop, isFollowingTailRef.current)
      syncBottomButton(target)
    },
    [contentReady, rememberScroll, syncBottomButton]
  )

  const scrollToBottom = useCallback(
    (_instant?: boolean) => {
      armFollow(true)
    },
    [armFollow]
  )

  const markAtBottom = useCallback(() => {
    armFollow(false)
  }, [armFollow])

  const beginKeyboardScroll = useCallback(() => {
    muteScrollIntentRef.current = true
    isFollowingTailRef.current = false
    const viewport = scrollViewportRef.current
    rememberScroll(
      viewport?.scrollTop ?? lastKnownScrollRef.current.scrollTop,
      false
    )
    syncBottomButton(viewport)
  }, [rememberScroll, syncBottomButton])

  const endKeyboardScroll = useCallback(() => {
    muteScrollIntentRef.current = false
    const viewport = scrollViewportRef.current
    if (!viewport) return
    if (hasScrollableOverflow(viewport) && isViewportAtBottom(viewport)) {
      isFollowingTailRef.current = true
      pendingRestoreRef.current = false
    } else if (hasScrollableOverflow(viewport)) {
      isFollowingTailRef.current = false
    }
    rememberScroll(viewport.scrollTop, isFollowingTailRef.current)
    syncBottomButton(viewport)
  }, [rememberScroll, syncBottomButton])

  const scrollToFindings = useCallback(() => {
    const findingsEl = scrollViewportRef.current?.querySelector(
      '[data-review-findings="unfixed"]'
    )
    if (findingsEl) {
      findingsEl.scrollIntoView({ behavior: 'smooth', block: 'start' })
      return
    }

    const msgs = messages ?? []
    const msgWithFindings = msgs.findIndex(
      msg => msg.role === 'assistant' && msg.content?.includes('<finding')
    )
    if (msgWithFindings >= 0 && virtualizedListRef.current) {
      virtualizedListRef.current.scrollToIndex(msgWithFindings, {
        align: 'start',
      })

      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current)
      }
      scrollTimeoutRef.current = setTimeout(() => {
        const el = scrollViewportRef.current?.querySelector(
          '[data-review-findings="unfixed"]'
        )
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
      }, 100)
    }
  }, [messages, virtualizedListRef])

  return {
    scrollViewportRef,
    isAtBottom,
    areFindingsVisible,
    scrollToBottom,
    markAtBottom,
    beginKeyboardScroll,
    endKeyboardScroll,
    scrollToFindings,
    handleScroll,
  }
}

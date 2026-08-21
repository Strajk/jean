import { createRef } from 'react'
import { act, fireEvent, render, screen } from '@/test/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatNavigationTrail } from './ChatNavigationTrail'
import { JUMP_LAST_ASSISTANT_TEXT_EVENT } from './chat-nav-utils'
import type { VirtualizedMessageListHandle } from './VirtualizedMessageList'
import { useUIStore } from '@/store/ui-store'
import type { ChatMessage } from '@/types/chat'

function msg(
  id: string,
  role: 'user' | 'assistant',
  content = id
): ChatMessage {
  return {
    id,
    session_id: 'session-1',
    role,
    content,
    timestamp: 1,
    tool_calls: [],
  }
}

// Two prompts (indexes 0 and 2) so the trail renders and prev/next has room.
const MESSAGES: ChatMessage[] = [
  msg('u1', 'user', 'First question'),
  msg('a1', 'assistant', 'First answer'),
  msg('u2', 'user', 'Second question'),
  msg('a2', 'assistant', 'Second answer'),
]

function makeListHandle(): VirtualizedMessageListHandle {
  return {
    scrollToIndex: vi.fn(),
    isIndexInView: vi.fn(() => false),
    // null range keeps active-tracking DOM-driven; no anchors are rendered in
    // the detached viewport, so mount settles active on the first prompt.
    getVisibleRange: vi.fn(() => null),
  }
}

function renderTrail(
  opts: {
    isModal?: boolean
    /** Scroll metrics; defaults describe a viewport NOT near the bottom. */
    scrollHeight?: number
    clientHeight?: number
    scrollTop?: number
  } = {}
) {
  const handle = makeListHandle()
  const listRef = createRef<VirtualizedMessageListHandle>()
  ;(listRef as { current: VirtualizedMessageListHandle }).current = handle
  const viewport = document.createElement('div')
  // jsdom has no layout engine, so scroll metrics/scrollTo are stubbed here.
  const scrollTo = vi.fn()
  viewport.scrollTo = scrollTo as unknown as typeof viewport.scrollTo
  Object.defineProperty(viewport, 'scrollHeight', {
    value: opts.scrollHeight ?? 9999,
  })
  Object.defineProperty(viewport, 'clientHeight', {
    value: opts.clientHeight ?? 0,
  })
  Object.defineProperty(viewport, 'scrollTop', { value: opts.scrollTop ?? 0 })
  const scrollViewportRef = createRef<HTMLDivElement>()
  ;(scrollViewportRef as { current: HTMLDivElement }).current = viewport

  render(
    <ChatNavigationTrail
      messages={MESSAGES}
      listRef={listRef}
      scrollViewportRef={scrollViewportRef}
      isModal={opts.isModal ?? false}
    />
  )
  return {
    scrollToIndex: handle.scrollToIndex as ReturnType<typeof vi.fn>,
    scrollTo,
    viewport,
  }
}

function dispatchJump(direction: 'prev' | 'next') {
  act(() => {
    window.dispatchEvent(
      new CustomEvent('jump-user-message', { detail: { direction } })
    )
  })
}

describe('ChatNavigationTrail', () => {
  beforeEach(() => {
    useUIStore.setState({ sessionChatModalOpen: false })
  })
  afterEach(() => {
    useUIStore.setState({ sessionChatModalOpen: false })
    vi.unstubAllGlobals()
  })

  it('flashes the target message bubble on jump', () => {
    // Run flashMessage's requestAnimationFrame synchronously so we can assert.
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })
    const { viewport } = renderTrail()
    // Mirror the user-message DOM: id on a wrapper, bubble first, then the
    // labeled-actions row (Copy) underneath — last child must NOT flash.
    const wrapper = document.createElement('div')
    wrapper.setAttribute('data-message-id', 'u1')
    const bubble = document.createElement('div')
    bubble.setAttribute('data-message-bubble', '')
    const copyRow = document.createElement('div')
    wrapper.append(bubble, copyRow)
    viewport.appendChild(wrapper)

    fireEvent.click(screen.getByRole('button', { name: 'Jump to message 1' }))
    expect(bubble.classList.contains('jean-nav-flash')).toBe(true)
    expect(wrapper.classList.contains('jean-nav-flash')).toBe(false)
    expect(copyRow.classList.contains('jean-nav-flash')).toBe(false)
  })

  it('renders one tick per user prompt', () => {
    renderTrail()
    expect(
      screen.getAllByRole('button', { name: /Jump to message/ })
    ).toHaveLength(2)
  })

  it('jumps with the up/down buttons', () => {
    const { scrollToIndex, scrollTo } = renderTrail()
    // Active settles on the first prompt at mount, so "prev" re-snaps to it
    // and "next" advances to the second prompt.
    fireEvent.click(screen.getByRole('button', { name: 'Previous message' }))
    expect(scrollToIndex).toHaveBeenCalledWith(0, { align: 'start' })
    fireEvent.click(screen.getByRole('button', { name: 'Next message' }))
    expect(scrollToIndex).toHaveBeenCalledWith(2, { align: 'start' })
    // On the last prompt now, "next" scrolls to the bottom.
    fireEvent.click(screen.getByRole('button', { name: 'Next message' }))
    expect(scrollTo).toHaveBeenCalledWith({ top: 9999, behavior: 'smooth' })
  })

  function renderWith(messages: ChatMessage[]) {
    const listRef = createRef<VirtualizedMessageListHandle>()
    ;(listRef as { current: VirtualizedMessageListHandle }).current =
      makeListHandle()
    const scrollViewportRef = createRef<HTMLDivElement>()
    ;(scrollViewportRef as { current: HTMLDivElement }).current =
      document.createElement('div')
    return render(
      <ChatNavigationTrail
        messages={messages}
        listRef={listRef}
        scrollViewportRef={scrollViewportRef}
      />
    )
  }

  it('renders nothing when there are no user prompts', () => {
    const { container } = renderWith([msg('a1', 'assistant')])
    expect(container.querySelector('button')).toBeNull()
  })

  it('renders with a single user prompt (one tick + nav buttons)', () => {
    // A one-prompt/long-response chat still gets the tick and shortcuts.
    renderWith([msg('u1', 'user'), msg('a1', 'assistant')])
    expect(
      screen.getAllByRole('button', { name: /Jump to message/ })
    ).toHaveLength(1)
    expect(
      screen.getByRole('button', { name: 'Next message' })
    ).toBeInTheDocument()
  })

  it('scrolls to the prompt when its tick is clicked', () => {
    const { scrollToIndex } = renderTrail()
    fireEvent.click(screen.getByRole('button', { name: 'Jump to message 1' }))
    expect(scrollToIndex).toHaveBeenCalledWith(0, { align: 'start' })
  })

  it('jumps to the next user prompt on the keyboard event', () => {
    const { scrollToIndex } = renderTrail()
    dispatchJump('next')
    // Active settles on the first prompt (index 0) at mount, so next -> 2.
    expect(scrollToIndex).toHaveBeenCalledWith(2, { align: 'start' })
  })

  it('marks the last prompt active when the viewport is at the bottom', () => {
    // Reading-line scrollspy would leave the final tick dark at the bottom;
    // the at-bottom override forces it active.
    renderTrail({ scrollHeight: 1000, clientHeight: 900, scrollTop: 100 })
    expect(
      screen.getByRole('button', { name: 'Jump to message 2' })
    ).toHaveAttribute('aria-current', 'true')
    expect(
      screen.getByRole('button', { name: 'Jump to message 1' })
    ).not.toHaveAttribute('aria-current')
  })

  it('scrolls to the bottom when "next" is pressed on the last prompt', () => {
    const { scrollToIndex, scrollTo } = renderTrail()
    dispatchJump('next') // 0 -> 2 (last prompt now active)
    expect(scrollToIndex).toHaveBeenCalledWith(2, { align: 'start' })
    dispatchJump('next') // no next prompt -> scroll to bottom instead
    expect(scrollTo).toHaveBeenCalledWith({ top: 9999, behavior: 'smooth' })
  })

  it('snaps back to the first prompt on "prev" when already there', () => {
    // A long reply below the only/first prompt used to make Prev a no-op
    // because that prompt was already the active landmark.
    const { scrollToIndex, scrollTo } = renderTrail()
    dispatchJump('prev')
    expect(scrollToIndex).toHaveBeenCalledWith(0, { align: 'start' })
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('snaps back to the only prompt on "prev" in a one-turn session', () => {
    const handle = makeListHandle()
    const listRef = createRef<VirtualizedMessageListHandle>()
    ;(listRef as { current: VirtualizedMessageListHandle }).current = handle
    const viewport = document.createElement('div')
    viewport.scrollTo = vi.fn() as unknown as typeof viewport.scrollTo
    const scrollViewportRef = createRef<HTMLDivElement>()
    ;(scrollViewportRef as { current: HTMLDivElement }).current = viewport
    render(
      <ChatNavigationTrail
        messages={[msg('u1', 'user'), msg('a1', 'assistant')]}
        listRef={listRef}
        scrollViewportRef={scrollViewportRef}
      />
    )
    dispatchJump('prev')
    expect(handle.scrollToIndex).toHaveBeenCalledWith(0, { align: 'start' })
  })

  it('ignores the keyboard event on the background window while the session modal is open', () => {
    const { scrollToIndex } = renderTrail({ isModal: false })
    act(() => {
      useUIStore.setState({ sessionChatModalOpen: true })
    })
    dispatchJump('next')
    expect(scrollToIndex).not.toHaveBeenCalled()
  })

  it('still handles the keyboard event on the modal surface itself', () => {
    const { scrollToIndex } = renderTrail({ isModal: true })
    act(() => {
      useUIStore.setState({ sessionChatModalOpen: true })
    })
    dispatchJump('next')
    expect(scrollToIndex).toHaveBeenCalledWith(2, { align: 'start' })
  })

  it('jumps to the last prose block of the latest assistant reply', () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })
    const { scrollToIndex, viewport } = renderTrail()
    const wrapper = document.createElement('div')
    wrapper.setAttribute('data-message-id', 'a2')
    const intro = document.createElement('div')
    intro.setAttribute('data-assistant-text-part', '')
    intro.scrollIntoView = vi.fn()
    const recap = document.createElement('div')
    recap.setAttribute('data-assistant-text-part', '')
    recap.scrollIntoView = vi.fn()
    wrapper.append(intro, recap)
    viewport.appendChild(wrapper)

    act(() => {
      window.dispatchEvent(new CustomEvent(JUMP_LAST_ASSISTANT_TEXT_EVENT))
    })

    expect(scrollToIndex).toHaveBeenCalledWith(3, { align: 'start' })
    expect(recap.scrollIntoView).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'start',
    })
    expect(intro.scrollIntoView).not.toHaveBeenCalled()
    expect(recap.classList.contains('jean-nav-flash')).toBe(true)
    vi.unstubAllGlobals()
  })
})

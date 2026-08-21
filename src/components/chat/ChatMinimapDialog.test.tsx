import { createRef } from 'react'
import { act, fireEvent, render, screen, within } from '@/test/test-utils'
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { ChatNavigationTrail } from './ChatNavigationTrail'
import { TOGGLE_CHAT_MINIMAP_EVENT } from './chat-nav-utils'
import { DISMISS_TRANSIENT_UI_EVENT } from '@/lib/dismiss-transient-ui'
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

const MESSAGES: ChatMessage[] = [
  msg('u1', 'user', 'First question'),
  msg('a1', 'assistant', 'First answer\nmore detail'),
  msg('u2', 'user', 'Second question'),
  msg('a2', 'assistant', 'Second answer'),
]

function makeListHandle(): VirtualizedMessageListHandle {
  return {
    scrollToIndex: vi.fn(),
    isIndexInView: vi.fn(() => false),
    getVisibleRange: vi.fn(() => null),
  }
}

function renderTrail(
  opts: { isModal?: boolean; messages?: ChatMessage[] } = {}
) {
  const handle = makeListHandle()
  const listRef = createRef<VirtualizedMessageListHandle>()
  ;(listRef as { current: VirtualizedMessageListHandle }).current = handle
  const viewport = document.createElement('div')
  viewport.scrollTo = vi.fn() as unknown as typeof viewport.scrollTo
  const scrollViewportRef = createRef<HTMLDivElement>()
  ;(scrollViewportRef as { current: HTMLDivElement }).current = viewport

  render(
    <ChatNavigationTrail
      messages={opts.messages ?? MESSAGES}
      listRef={listRef}
      scrollViewportRef={scrollViewportRef}
      isModal={opts.isModal ?? false}
    />
  )
  return {
    scrollToIndex: handle.scrollToIndex as ReturnType<typeof vi.fn>,
  }
}

function toggleMinimap() {
  act(() => {
    window.dispatchEvent(new CustomEvent(TOGGLE_CHAT_MINIMAP_EVENT))
  })
}

async function openMinimapDialog() {
  toggleMinimap()
  return screen.findByRole('dialog', { name: 'Conversation minimap' })
}

describe('ChatMinimapDialog', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })

  beforeEach(() => {
    useUIStore.setState({ sessionChatModalOpen: false })
  })

  afterEach(() => {
    useUIStore.setState({ sessionChatModalOpen: false })
  })

  it('lists trimmed user and assistant text after the toggle event', async () => {
    renderTrail()
    const dialog = await openMinimapDialog()
    expect(
      within(dialog).getByRole('textbox', { name: 'Highlight matches' })
    ).toBeInTheDocument()
    expect(within(dialog).getByText('First question')).toBeInTheDocument()
    expect(within(dialog).getByText(/First answer/)).toBeInTheDocument()
    expect(within(dialog).getByText(/more detail/)).toBeInTheDocument()
    expect(within(dialog).getByText('Second question')).toBeInTheDocument()
    expect(within(dialog).getByText('Second answer')).toBeInTheDocument()
    expect(
      within(dialog).getByRole('option', { name: /First question/ }).textContent
    ).not.toMatch(/^\s*1\b/)
  })

  it('shows waiting / no-reply placeholders instead of a blank assistant slot', async () => {
    renderTrail({
      messages: [
        msg('u1', 'user', 'Skipped'),
        msg('u2', 'user', 'Still going'),
      ],
    })
    const dialog = await openMinimapDialog()
    expect(within(dialog).getByText('no reply')).toBeInTheDocument()
    expect(within(dialog).getByText('waiting…')).toBeInTheDocument()
  })

  it('shows the Recap body instead of the leading assistant prose', async () => {
    renderTrail({
      messages: [
        msg('u1', 'user', 'Fix auth'),
        msg(
          'a1',
          'assistant',
          "I'll look at the redirect next.\n\n## Recap\n\nFixed the auth redirect."
        ),
      ],
    })
    const dialog = await openMinimapDialog()
    expect(
      within(dialog).getByText('Fixed the auth redirect.')
    ).toBeInTheDocument()
    expect(
      within(dialog).queryByText(/I'll look at the redirect/)
    ).not.toBeInTheDocument()
  })

  it('highlights matches in place without hiding or reordering turns', async () => {
    renderTrail()
    const dialog = await openMinimapDialog()
    fireEvent.change(
      within(dialog).getByRole('textbox', { name: 'Highlight matches' }),
      { target: { value: 'Second' } }
    )

    const options = within(dialog).getAllByRole('option')
    expect(options).toHaveLength(2)
    expect(options[0]?.textContent).toContain('First question')
    expect(options[1]?.textContent).toContain('Second question')
    expect(within(dialog).getByText('First question')).toBeInTheDocument()

    const marks = [...dialog.querySelectorAll('mark')].map(el => el.textContent)
    expect(marks.length).toBeGreaterThan(0)
    expect(marks.every(text => text === 'Second')).toBe(true)
  })

  it('jumps to the selected user prompt and closes', async () => {
    const { scrollToIndex } = renderTrail()
    const dialog = await openMinimapDialog()
    fireEvent.click(within(dialog).getByText('Second question'))
    expect(scrollToIndex).toHaveBeenCalledWith(2, { align: 'start' })
    expect(
      screen.queryByRole('dialog', { name: 'Conversation minimap' })
    ).not.toBeInTheDocument()
  })

  it('shows an empty state when the session has no user prompts', async () => {
    renderTrail({ messages: [msg('a1', 'assistant', 'hi')] })
    toggleMinimap()

    expect(
      await screen.findByText('No messages in this conversation.')
    ).toBeInTheDocument()
  })

  it('ignores the toggle on the background window while the session modal is open', () => {
    renderTrail({ isModal: false })
    act(() => {
      useUIStore.setState({ sessionChatModalOpen: true })
    })
    toggleMinimap()
    expect(
      screen.queryByRole('dialog', { name: 'Conversation minimap' })
    ).not.toBeInTheDocument()
  })

  it('still opens on the modal surface itself', async () => {
    renderTrail({ isModal: true })
    act(() => {
      useUIStore.setState({ sessionChatModalOpen: true })
    })
    expect(await openMinimapDialog()).toBeInTheDocument()
  })

  it('closes when transient UI is dismissed', async () => {
    renderTrail()
    await openMinimapDialog()

    act(() => {
      window.dispatchEvent(new CustomEvent(DISMISS_TRANSIENT_UI_EVENT))
    })
    expect(
      screen.queryByRole('dialog', { name: 'Conversation minimap' })
    ).not.toBeInTheDocument()
  })

  it('toggles closed when the shortcut fires again', async () => {
    renderTrail()
    await openMinimapDialog()
    toggleMinimap()
    expect(
      screen.queryByRole('dialog', { name: 'Conversation minimap' })
    ).not.toBeInTheDocument()
  })
})

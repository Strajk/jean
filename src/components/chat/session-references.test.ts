import { describe, expect, it, vi } from 'vitest'
import type { ChatMessage } from '@/types/chat'
import {
  canonicalizeUrl,
  collectSessionReferences,
  dispatchJumpToMessage,
  flattenReferenceHrefs,
  flashMessageInViewport,
  scrollToLastAssistantTextPart,
  mergeTranscriptMessages,
  referenceLabel,
  REFERENCES_JUMP_EVENT,
  visibleMessageText,
} from './session-references'

function message(
  partial: Pick<ChatMessage, 'id' | 'role' | 'content'> & Partial<ChatMessage>
): ChatMessage {
  return {
    session_id: 's1',
    timestamp: 1,
    tool_calls: [],
    ...partial,
  }
}

describe('canonicalizeUrl', () => {
  it('lowercases the host, strips a trailing slash, and drops tracking params', () => {
    expect(
      canonicalizeUrl(
        'https://GitLab.com/group/repo/-/merge_requests/12/?utm_source=slack&fbclid=abc'
      )
    ).toBe('https://gitlab.com/group/repo/-/merge_requests/12')
  })

  it('rejects non-http schemes', () => {
    expect(canonicalizeUrl('javascript:alert(1)')).toBeNull()
  })
})

describe('referenceLabel', () => {
  it('prefers a markdown label that is not itself a URL', () => {
    expect(
      referenceLabel('https://gitlab.com/a/b/-/merge_requests/3', 'MR 3')
    ).toBe('MR 3')
  })

  it('falls back to the path when the label is the raw href', () => {
    expect(
      referenceLabel(
        'https://kiwi.slack.com/archives/C123/p456',
        'https://kiwi.slack.com/archives/C123/p456'
      )
    ).toBe('/archives/C123/p456')
  })
})

describe('visibleMessageText', () => {
  it('uses assistant content_blocks text when content is empty', () => {
    expect(
      visibleMessageText(
        message({
          id: 'a1',
          role: 'assistant',
          content: '  ',
          content_blocks: [
            { type: 'thinking', thinking: 'https://secret.example/nope' },
            { type: 'text', text: 'See https://docs.example/page' },
          ],
        })
      )
    ).toBe('See https://docs.example/page')
  })

  it('does not scan thinking when content is present', () => {
    expect(
      visibleMessageText(
        message({
          id: 'a1',
          role: 'assistant',
          content: 'Visible https://ok.example',
          content_blocks: [
            { type: 'thinking', thinking: 'https://secret.example/nope' },
          ],
        })
      )
    ).toBe('Visible https://ok.example')
  })
})

describe('mergeTranscriptMessages', () => {
  it('keeps disk-only older messages and appends live-only new ones', () => {
    const older = message({
      id: 'old',
      role: 'user',
      content: 'https://old.example',
    })
    const shared = message({
      id: 'mid',
      role: 'assistant',
      content: 'partial',
    })
    const streamed = message({
      id: 'mid',
      role: 'assistant',
      content: 'partial https://live.example',
    })
    const newer = message({
      id: 'new',
      role: 'user',
      content: 'https://new.example',
    })

    const merged = mergeTranscriptMessages([older, shared], [streamed, newer])
    expect(merged.map(item => item.id)).toEqual(['old', 'mid', 'new'])
    expect(merged[1]?.content).toBe('partial https://live.example')
  })
})

describe('collectSessionReferences', () => {
  it('dedupes by canonical URL, keeps the first mention, and groups by host', () => {
    const groups = collectSessionReferences([
      message({
        id: 'u1',
        role: 'user',
        content:
          'Please look at [the MR](https://gitlab.com/acme/app/-/merge_requests/9) and https://kiwi.slack.com/archives/C1/p1',
      }),
      message({
        id: 'a1',
        role: 'assistant',
        content:
          'Same MR again https://gitlab.com/acme/app/-/merge_requests/9/ plus https://docs.example/guide',
      }),
    ])

    expect(groups.map(group => group.host)).toEqual([
      'gitlab.com',
      'kiwi.slack.com',
      'docs.example',
    ])
    expect(groups[0]?.items).toEqual([
      expect.objectContaining({
        label: 'the MR',
        count: 2,
        messageId: 'u1',
        href: 'https://gitlab.com/acme/app/-/merge_requests/9',
      }),
    ])
    expect(groups[1]?.items[0]).toEqual(
      expect.objectContaining({
        label: '/archives/C1/p1',
        count: 1,
        messageId: 'u1',
      })
    )
    expect(flattenReferenceHrefs(groups)).toEqual([
      'https://gitlab.com/acme/app/-/merge_requests/9',
      'https://kiwi.slack.com/archives/C1/p1',
      'https://docs.example/guide',
    ])
  })

  it('ignores thinking blocks and tool-only messages', () => {
    const groups = collectSessionReferences([
      message({
        id: 'a1',
        role: 'assistant',
        content: '',
        content_blocks: [
          { type: 'thinking', thinking: 'https://hidden.example/x' },
        ],
        tool_calls: [
          {
            id: 't1',
            name: 'WebFetch',
            input: { url: 'https://hidden.example/fetch' },
          },
        ],
      }),
    ])
    expect(groups).toEqual([])
  })
})

describe('dispatchJumpToMessage', () => {
  it('fires the jump custom event', () => {
    const listener = vi.fn()
    window.addEventListener(REFERENCES_JUMP_EVENT, listener)
    dispatchJumpToMessage('msg-9')
    window.removeEventListener(REFERENCES_JUMP_EVENT, listener)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        detail: { messageId: 'msg-9' },
      })
    )
  })
})

describe('flashMessageInViewport', () => {
  it('flashes the message bubble when the node is already in the DOM', () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })
    const viewport = document.createElement('div')
    const wrapper = document.createElement('div')
    wrapper.setAttribute('data-message-id', 'm1')
    const bubble = document.createElement('div')
    bubble.setAttribute('data-message-bubble', '')
    const copyRow = document.createElement('div')
    wrapper.append(bubble, copyRow)
    viewport.appendChild(wrapper)

    flashMessageInViewport(viewport, 'm1')

    expect(bubble.classList.contains('jean-nav-flash')).toBe(true)
    expect(wrapper.classList.contains('jean-nav-flash')).toBe(false)
    expect(copyRow.classList.contains('jean-nav-flash')).toBe(false)
    vi.unstubAllGlobals()
  })

  it('falls back to the message wrapper when no bubble is marked', () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })
    const viewport = document.createElement('div')
    const wrapper = document.createElement('div')
    wrapper.setAttribute('data-message-id', 'a1')
    wrapper.appendChild(document.createElement('div'))
    viewport.appendChild(wrapper)

    flashMessageInViewport(viewport, 'a1')

    expect(wrapper.classList.contains('jean-nav-flash')).toBe(true)
    vi.unstubAllGlobals()
  })
})

describe('scrollToLastAssistantTextPart', () => {
  it('scrolls and flashes the last prose block in the message', () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })
    const viewport = document.createElement('div')
    const wrapper = document.createElement('div')
    wrapper.setAttribute('data-message-id', 'a1')
    const intro = document.createElement('div')
    intro.setAttribute('data-assistant-text-part', '')
    intro.textContent = 'I will start.'
    intro.scrollIntoView = vi.fn()
    const recap = document.createElement('div')
    recap.setAttribute('data-assistant-text-part', '')
    recap.textContent = 'Final long response'
    recap.scrollIntoView = vi.fn()
    wrapper.append(intro, recap)
    viewport.appendChild(wrapper)

    scrollToLastAssistantTextPart(viewport, 'a1')

    expect(recap.scrollIntoView).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'start',
    })
    expect(intro.scrollIntoView).not.toHaveBeenCalled()
    expect(recap.classList.contains('jean-nav-flash')).toBe(true)
    expect(intro.classList.contains('jean-nav-flash')).toBe(false)
    vi.unstubAllGlobals()
  })

  it('prefers the live streaming turn when no message id is given', () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })
    const viewport = document.createElement('div')
    const older = document.createElement('div')
    older.setAttribute('data-assistant-text-part', '')
    older.scrollIntoView = vi.fn()
    const live = document.createElement('div')
    live.setAttribute('data-streaming-assistant', '')
    const part = document.createElement('div')
    part.setAttribute('data-assistant-text-part', '')
    part.scrollIntoView = vi.fn()
    live.appendChild(part)
    viewport.append(older, live)

    scrollToLastAssistantTextPart(viewport, null)

    expect(part.scrollIntoView).toHaveBeenCalled()
    expect(older.scrollIntoView).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

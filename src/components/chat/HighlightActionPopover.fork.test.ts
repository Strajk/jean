import { describe, expect, it } from 'vitest'
import {
  forkOriginHighlight,
  resolveForkAssistantMessageId,
  toMarkdownQuote,
} from './HighlightActionPopover'

describe('toMarkdownQuote', () => {
  it('quotes a single line and ends with a newline', () => {
    expect(toMarkdownQuote('hello')).toBe('> hello\n')
  })

  it('prefixes every line of a multi-line selection', () => {
    expect(toMarkdownQuote('line one\nline two\n')).toBe(
      '> line one\n> line two\n'
    )
  })

  it('normalizes CRLF and keeps blank lines as quoted empties', () => {
    expect(toMarkdownQuote('a\r\n\r\nb')).toBe('> a\n> \n> b\n')
  })

  it('handles empty-ish input without throwing', () => {
    expect(toMarkdownQuote('')).toBe('> \n')
    expect(toMarkdownQuote('   ')).toBe('> \n')
  })
})

describe('resolveForkAssistantMessageId', () => {
  function mountMessages(
    messages: { id: string; role: 'user' | 'assistant' }[]
  ) {
    const container = document.createElement('div')
    for (const m of messages) {
      const el = document.createElement('div')
      el.setAttribute('data-message-id', m.id)
      el.setAttribute('data-message-role', m.role)
      container.appendChild(el)
    }
    document.body.appendChild(container)
    return container
  }

  it('returns the assistant message id when selection is in an assistant bubble', () => {
    const container = mountMessages([
      { id: 'u1', role: 'user' },
      { id: 'a1', role: 'assistant' },
    ])
    const assistant = container.querySelector('[data-message-id="a1"]')
    expect(resolveForkAssistantMessageId(assistant, container, 'a1')).toBe('a1')
    container.remove()
  })

  it('walks back to the prior assistant when selection is in a user bubble', () => {
    const container = mountMessages([
      { id: 'u1', role: 'user' },
      { id: 'a1', role: 'assistant' },
      { id: 'u2', role: 'user' },
    ])
    const user = container.querySelector('[data-message-id="u2"]')
    expect(resolveForkAssistantMessageId(user, container, 'u2')).toBe('a1')
    container.remove()
  })

  it('returns null when there is no prior assistant for a user selection', () => {
    const container = mountMessages([{ id: 'u1', role: 'user' }])
    const user = container.querySelector('[data-message-id="u1"]')
    expect(resolveForkAssistantMessageId(user, container, 'u1')).toBeNull()
    container.remove()
  })

  it('falls back to the selected id when role attrs are missing', () => {
    const container = document.createElement('div')
    const el = document.createElement('div')
    el.setAttribute('data-message-id', 'mystery')
    container.appendChild(el)
    expect(resolveForkAssistantMessageId(el, container, 'mystery')).toBe(
      'mystery'
    )
  })
})

describe('forkOriginHighlight', () => {
  it('returns a teal mark when the selection is the fork cut point', () => {
    expect(
      forkOriginHighlight({
        id: 'h1',
        selectedMessageId: 'a1',
        forkMessageId: 'a1',
        text: 'gimme link',
        startOffset: 4,
      })
    ).toEqual({
      id: 'h1',
      message_id: 'a1',
      text: 'gimme link',
      start_offset: 4,
      kind: 'fork',
    })
  })

  it('skips the mark when the selection is a user bubble walked back to an assistant', () => {
    expect(
      forkOriginHighlight({
        id: 'h1',
        selectedMessageId: 'u2',
        forkMessageId: 'a1',
        text: 'gimme link',
        startOffset: 0,
      })
    ).toBeNull()
  })
})

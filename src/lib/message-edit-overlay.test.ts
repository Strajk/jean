import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '@/types/chat'
import {
  displayedMessageProse,
  mergeOverlayHitsIntoSearch,
  originalMessageProse,
  overlayAfterSave,
  overlaySearchHits,
  textMatchesQuery,
} from './message-edit-overlay'

function message(
  partial: Partial<ChatMessage> & Pick<ChatMessage, 'role'>
): ChatMessage {
  return {
    id: 'm1',
    session_id: 's1',
    content: '',
    timestamp: 1,
    tool_calls: [],
    ...partial,
  }
}

describe('message-edit-overlay helpers', () => {
  it('reads assistant prose from content blocks when content is empty', () => {
    const assistant = message({
      role: 'assistant',
      content: '',
      content_blocks: [
        { type: 'text', text: 'Hello' },
        { type: 'text', text: 'world' },
      ],
    })
    expect(originalMessageProse(assistant)).toBe('Hello\nworld')
  })

  it('prefers the overlay for displayed prose', () => {
    const assistant = message({ role: 'assistant', content: 'original' })
    expect(displayedMessageProse(assistant, 'shorter')).toBe('shorter')
    expect(displayedMessageProse(assistant, undefined)).toBe('original')
  })

  it('drops the overlay when saved text matches the original', () => {
    expect(overlayAfterSave('hello', 'hello')).toBeUndefined()
    expect(overlayAfterSave('hello', 'hi')).toBe('hi')
  })

  it('matches overlay text with AND query terms', () => {
    expect(
      textMatchesQuery('implementation last then examples', 'last examples')
    ).toBe(true)
    expect(textMatchesQuery('implementation last', 'last examples')).toBe(false)
  })

  it('merges overlay hits into transcript search results', () => {
    const hits = overlaySearchHits(
      { 'session-1': { 'msg-1': 'the webhook retry bug is here' } },
      'webhook retry'
    )
    expect(hits).toHaveLength(1)

    const merged = mergeOverlayHitsIntoSearch(
      [
        {
          sessionId: 'session-2',
          worktreeId: 'wt',
          sessionName: 'other',
          matchCount: 1,
          matches: [{ role: 'user', snippet: 'unrelated' }],
          updatedAt: 1,
        },
      ],
      hits
    )

    expect(merged).toHaveLength(2)
    expect(merged[1]?.sessionId).toBe('session-1')
    expect(merged[1]?.matches[0]?.snippet).toMatch(/webhook retry/)
  })
})

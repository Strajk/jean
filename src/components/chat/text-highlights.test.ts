import { describe, expect, it } from 'vitest'
import type { TextHighlight } from '@/types/chat'
import {
  ASK_HIGHLIGHT_NAME,
  FORK_HIGHLIGHT_NAME,
  USER_HIGHLIGHT_NAME,
  highlightRegistryName,
  isAskHighlight,
} from './text-highlights'

function hl(overrides: Partial<TextHighlight> = {}): TextHighlight {
  return {
    id: 'h1',
    message_id: 'm1',
    text: 'descriptor',
    start_offset: 0,
    ...overrides,
  }
}

describe('ask vs highlight paint', () => {
  it('treats missing kind as a regular yellow highlight', () => {
    expect(isAskHighlight(hl())).toBe(false)
    expect(highlightRegistryName(hl())).toBe(USER_HIGHLIGHT_NAME)
  })

  it('paints kind=ask into the blue registry', () => {
    const ask = hl({ kind: 'ask' })
    expect(isAskHighlight(ask)).toBe(true)
    expect(highlightRegistryName(ask)).toBe(ASK_HIGHLIGHT_NAME)
  })

  it('paints a legacy ask highlight blue when a thread is anchored to it', () => {
    const legacy = hl({ id: 'old-ask' })
    expect(isAskHighlight(legacy)).toBe(false)
    expect(isAskHighlight(legacy, { 'old-ask': 't1' })).toBe(true)
    expect(highlightRegistryName(legacy, { 'old-ask': 't1' })).toBe(
      ASK_HIGHLIGHT_NAME
    )
  })

  it('does not treat a regular highlight as ask just because another thread exists', () => {
    const mark = hl({ id: 'yellow', kind: 'highlight' })
    expect(isAskHighlight(mark, { other: 't1' })).toBe(false)
    expect(highlightRegistryName(mark, { other: 't1' })).toBe(
      USER_HIGHLIGHT_NAME
    )
  })

  it('paints kind=fork into the teal registry, not ask', () => {
    const fork = hl({ kind: 'fork' })
    expect(isAskHighlight(fork)).toBe(false)
    expect(highlightRegistryName(fork)).toBe(FORK_HIGHLIGHT_NAME)
  })
})

import { describe, expect, it } from 'vitest'
import {
  formatDayDividerLabel,
  formatDuration,
  formatMessageTimestamp,
  getAssistantDurationMs,
  shouldInsertDayDivider,
} from './time-utils'
import type { ChatMessage } from '@/types/chat'

describe('formatDuration', () => {
  it('formats sub-minute durations as seconds only', () => {
    expect(formatDuration(0)).toBe('0s')
    expect(formatDuration(23_999)).toBe('23s')
  })

  it('formats minute boundaries as mm:ss', () => {
    expect(formatDuration(60_000)).toBe('01:00')
    expect(formatDuration(145_000)).toBe('02:25')
  })
})

describe('formatMessageTimestamp', () => {
  const now = new Date(2026, 7, 28, 12, 0, 0)
  const unixSeconds = (date: Date) => Math.floor(date.getTime() / 1000)

  it('returns null for missing timestamps', () => {
    expect(formatMessageTimestamp(0, now, 'en-US')).toBeNull()
    expect(formatMessageTimestamp(-1, now, 'en-US')).toBeNull()
  })

  it('shows only the time for messages from today', () => {
    const timestamp = unixSeconds(new Date(2026, 7, 28, 15, 4, 0))
    expect(formatMessageTimestamp(timestamp, now, 'en-US')).toBe('3:04 PM')
  })

  it('includes the date for messages from another day this year', () => {
    const timestamp = unixSeconds(new Date(2026, 7, 12, 9, 5, 0))
    const label = formatMessageTimestamp(timestamp, now, 'en-US')
    expect(label).toContain('Aug 12')
    expect(label).toMatch(/9:05/)
    expect(label).not.toContain('2026')
  })

  it('includes the year for messages from another year', () => {
    const timestamp = unixSeconds(new Date(2025, 11, 31, 23, 59, 0))
    const label = formatMessageTimestamp(timestamp, now, 'en-US')
    expect(label).toContain('2025')
    expect(label).toContain('Dec 31')
  })

  it('accepts unix milliseconds', () => {
    const timestamp = new Date(2026, 7, 28, 8, 0, 0).getTime()
    expect(formatMessageTimestamp(timestamp, now, 'en-US')).toBe('8:00 AM')
  })
})

describe('formatDayDividerLabel', () => {
  const now = new Date(2026, 7, 28, 12, 0, 0)
  const unixSeconds = (date: Date) => Math.floor(date.getTime() / 1000)

  it('labels today and yesterday', () => {
    expect(
      formatDayDividerLabel(unixSeconds(new Date(2026, 7, 28, 9, 0, 0)), now)
    ).toBe('Today')
    expect(
      formatDayDividerLabel(unixSeconds(new Date(2026, 7, 27, 23, 59, 0)), now)
    ).toBe('Yesterday')
  })

  it('uses a short date for other days this year', () => {
    const label = formatDayDividerLabel(
      unixSeconds(new Date(2026, 7, 12, 9, 0, 0)),
      now,
      'en-US'
    )
    expect(label).toBe('Aug 12')
  })

  it('includes the year for other years', () => {
    const label = formatDayDividerLabel(
      unixSeconds(new Date(2025, 11, 31, 23, 59, 0)),
      now,
      'en-US'
    )
    expect(label).toContain('2025')
    expect(label).toContain('Dec 31')
  })
})

describe('shouldInsertDayDivider', () => {
  const unixSeconds = (date: Date) => Math.floor(date.getTime() / 1000)
  const today = unixSeconds(new Date(2026, 7, 28, 15, 0, 0))
  const yesterday = unixSeconds(new Date(2026, 7, 27, 15, 0, 0))

  it('inserts before the first dated message', () => {
    expect(shouldInsertDayDivider(undefined, today)).toBe(true)
  })

  it('inserts when the local day changes', () => {
    expect(shouldInsertDayDivider(yesterday, today)).toBe(true)
  })

  it('does not insert for messages on the same day', () => {
    const laterToday = unixSeconds(new Date(2026, 7, 28, 22, 0, 0))
    expect(shouldInsertDayDivider(today, laterToday)).toBe(false)
  })

  it('skips messages with no usable timestamp', () => {
    expect(shouldInsertDayDivider(undefined, 0)).toBe(false)
    expect(shouldInsertDayDivider(today, 0)).toBe(false)
  })
})

describe('getAssistantDurationMs', () => {
  const messages: ChatMessage[] = [
    {
      id: 'user-1',
      session_id: 'session-1',
      role: 'user',
      content: 'Prompt',
      timestamp: 100,
      tool_calls: [],
      content_blocks: [],
    },
    {
      id: 'assistant-1',
      session_id: 'session-1',
      role: 'assistant',
      content: 'Reply',
      timestamp: 123,
      tool_calls: [],
      content_blocks: [],
    },
  ]

  it('prefers stored duration for the final assistant message', () => {
    expect(getAssistantDurationMs(messages, 1, 145_000)).toBe(145_000)
  })

  it('falls back to user-to-assistant timestamp delta', () => {
    expect(getAssistantDurationMs(messages, 1, null)).toBe(23_000)
  })

  it('does not produce duration for user messages', () => {
    expect(getAssistantDurationMs(messages, 0, 145_000)).toBeNull()
  })
})

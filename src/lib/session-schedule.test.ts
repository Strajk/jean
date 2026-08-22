import { describe, expect, it } from 'vitest'
import {
  applyRelativePreset,
  combineLocalDateAndTime,
  dateToTimeInput,
  formatFireAt,
  formatRepeat,
  sessionHasScheduledMessages,
  toUnixSeconds,
} from './session-schedule'

describe('session-schedule helpers', () => {
  it('formats repeats in plain language', () => {
    expect(formatRepeat()).toBe('Does not repeat')
    expect(formatRepeat({ unit: 'hours', n: 1 })).toBe('every hour')
    expect(formatRepeat({ unit: 'hours', n: 4 })).toBe('every 4 hours')
    expect(formatRepeat({ unit: 'days', n: 1 })).toBe('every day')
    expect(formatRepeat({ unit: 'weeks', n: 2 })).toBe('every 2 weeks')
  })

  it('formats upcoming fire times relatively then as a date', () => {
    const now = Date.parse('2026-08-20T12:00:00')
    expect(formatFireAt(now / 1000 - 10, now)).toBe('due')
    expect(formatFireAt(now / 1000 + 30, now)).toBe('in under a minute')
    expect(formatFireAt(now / 1000 + 60, now)).toBe('in 1 minute')
    expect(formatFireAt(now / 1000 + 4 * 3600, now)).toBe('in 4 hours')
  })

  it('combines a calendar date with a time input in local time', () => {
    const date = new Date(2026, 7, 21)
    const combined = combineLocalDateAndTime(date, '13:45')
    expect(combined.getFullYear()).toBe(2026)
    expect(combined.getMonth()).toBe(7)
    expect(combined.getDate()).toBe(21)
    expect(combined.getHours()).toBe(13)
    expect(combined.getMinutes()).toBe(45)
    expect(dateToTimeInput(combined)).toBe('13:45')
    expect(toUnixSeconds(combined)).toBe(Math.floor(combined.getTime() / 1000))
  })

  it('builds tomorrow-noon from a relative preset', () => {
    const value = applyRelativePreset('tomorrow-noon')
    const now = new Date()
    const expected = new Date(now)
    expected.setDate(expected.getDate() + 1)
    expected.setHours(12, 0, 0, 0)
    expect(value.getHours()).toBe(12)
    expect(value.getMinutes()).toBe(0)
    expect(value.getDate()).toBe(expected.getDate())
  })

  it('treats wakeup or scheduled_messages as scheduled', () => {
    expect(sessionHasScheduledMessages({})).toBe(false)
    expect(sessionHasScheduledMessages({ scheduled_wakeup: { id: 'x' } })).toBe(
      true
    )
    expect(
      sessionHasScheduledMessages({
        scheduled_messages: [
          {
            id: '1',
            prompt: 'check usage',
            created_at_unix: 1,
            next_fire_at_unix: 2,
          },
        ],
      })
    ).toBe(true)
  })
})

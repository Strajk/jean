import { describe, expect, it } from 'vitest'
import {
  SESSION_PICKER_TAB_ORDER,
  cycleSessionPickerMode,
} from './session-picker-tabs'

describe('cycleSessionPickerMode', () => {
  it('walks Finished → Recent → Saved → Bookmarks', () => {
    expect(SESSION_PICKER_TAB_ORDER).toEqual([
      'finished',
      'history',
      'saved',
      'bookmarks',
    ])
    expect(cycleSessionPickerMode('finished', 'next')).toBe('history')
    expect(cycleSessionPickerMode('history', 'next')).toBe('saved')
    expect(cycleSessionPickerMode('saved', 'next')).toBe('bookmarks')
    expect(cycleSessionPickerMode('bookmarks', 'previous')).toBe('saved')
  })

  it('wraps at both ends', () => {
    expect(cycleSessionPickerMode('bookmarks', 'next')).toBe('finished')
    expect(cycleSessionPickerMode('finished', 'previous')).toBe('bookmarks')
  })
})

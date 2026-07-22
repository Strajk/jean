import { describe, expect, it } from 'vitest'
import { isSaved } from './session-utils'
import type { Session } from '@/types/chat'

function session(overrides: Partial<Session> = {}): Session {
  return {
    id: 's1',
    name: 'Session',
    order: 0,
    created_at: 1,
    updated_at: 2,
    messages: [],
    ...overrides,
  } as Session
}

describe('isSaved', () => {
  it('is false when saved_at is unset', () => {
    expect(isSaved(session())).toBe(false)
  })

  it('is true when saved_at is set and not archived', () => {
    expect(isSaved(session({ saved_at: 1000 }))).toBe(true)
  })

  it('is false when archived, even if saved (archive wins)', () => {
    expect(isSaved(session({ saved_at: 1000, archived_at: 2000 }))).toBe(false)
  })
})

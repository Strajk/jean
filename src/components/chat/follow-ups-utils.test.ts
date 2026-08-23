import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '@/types/chat'
import {
  extractFollowUps,
  extractFollowUpsFromMessage,
  splitFollowUpReason,
  stripFollowUpsFromMessage,
  stripFollowUpsFromText,
} from './follow-ups-utils'

function assistantMessage(text: string): ChatMessage {
  return {
    id: 'msg',
    session_id: 'session-1',
    role: 'assistant',
    content: text,
    timestamp: 1,
    tool_calls: [],
    content_blocks: [{ type: 'text', text }],
  }
}

const FULL = `Done.

## Recap

Fixed the bug.

## Follow-ups

- Add tests for the error path
- Deploy to staging

<notification-recap>Fixed the bug and shipped it.</notification-recap>`

describe('extractFollowUps', () => {
  it('parses bullet items under the Follow-ups heading', () => {
    expect(extractFollowUps(FULL)).toEqual([
      'Add tests for the error path',
      'Deploy to staging',
    ])
  })

  it('ignores the notification-recap line (not a bullet)', () => {
    expect(extractFollowUps(FULL)).not.toContain(
      'Fixed the bug and shipped it.'
    )
  })

  it('supports *, + and numbered bullets', () => {
    const text = '## Follow-ups\n\n* one\n+ two\n1. three\n2) four'
    expect(extractFollowUps(text)).toEqual(['one', 'two', 'three', 'four'])
  })

  it('strips wrapping markdown emphasis from bullets', () => {
    const text = '## Follow-ups\n\n- **Bold action**\n- `code action`'
    expect(extractFollowUps(text)).toEqual(['Bold action', 'code action'])
  })

  it('returns [] when there is no Follow-ups section', () => {
    expect(extractFollowUps('## Recap\n\nNo follow-ups here')).toEqual([])
  })

  it('stops at a following heading', () => {
    const text = '## Follow-ups\n\n- keep this\n\n## Other\n\n- drop this'
    expect(extractFollowUps(text)).toEqual(['keep this'])
  })

  it('accepts a trailing colon on the heading', () => {
    const text = '## Follow-ups:\n\n- Add tests\n- Deploy'
    expect(extractFollowUps(text)).toEqual(['Add tests', 'Deploy'])
  })

  it('treats bare one-decision-per-line items as follow-ups', () => {
    const text = `## Follow-ups

Do the recommended trio (smallest change, covers the reported bug)
Do everything (one pass now, no second review round)
Rethink from other angles (current framing may be wrong)`
    expect(extractFollowUps(text)).toEqual([
      'Do the recommended trio (smallest change, covers the reported bug)',
      'Do everything (one pass now, no second review round)',
      'Rethink from other angles (current framing may be wrong)',
    ])
  })

  it('does not turn notification-recap inner text into a chip', () => {
    const text = `## Follow-ups

- Add tests

<notification-recap>Fixed the bug and shipped it.</notification-recap>`
    expect(extractFollowUps(text)).toEqual(['Add tests'])
  })
})

describe('stripFollowUpsFromText', () => {
  it('removes the Follow-ups section and the notification-recap block', () => {
    expect(stripFollowUpsFromText(FULL)).toBe(
      'Done.\n\n## Recap\n\nFixed the bug.'
    )
  })

  it('removes a bare notification-recap even without follow-ups', () => {
    const text =
      'All good.\n\n<notification-recap>Spoke it.</notification-recap>'
    expect(stripFollowUpsFromText(text)).toBe('All good.')
  })

  it('leaves text without either marker untouched', () => {
    expect(stripFollowUpsFromText('## Recap\n\nJust a recap')).toBe(
      '## Recap\n\nJust a recap'
    )
  })

  it('removes a Follow-ups heading that has a trailing colon', () => {
    expect(
      stripFollowUpsFromText('Done.\n\n## Follow-ups:\n\n- Add tests')
    ).toBe('Done.')
  })
})

describe('stripFollowUpsFromMessage', () => {
  it('strips follow-ups from content and content_blocks', () => {
    const stripped = stripFollowUpsFromMessage(assistantMessage(FULL))
    expect(stripped.content).toBe('Done.\n\n## Recap\n\nFixed the bug.')
    expect(stripped.content_blocks?.[0]).toMatchObject({
      type: 'text',
      text: 'Done.\n\n## Recap\n\nFixed the bug.',
    })
  })

  it('returns the same reference when nothing to strip', () => {
    const msg = assistantMessage('## Recap\n\nnothing else')
    expect(stripFollowUpsFromMessage(msg)).toBe(msg)
  })

  it('strips a Follow-ups section split across consecutive text blocks', () => {
    const msg: ChatMessage = {
      ...assistantMessage('Done.'),
      content: '',
      content_blocks: [
        { type: 'text', text: 'Done.\n\n## Recap\n\nFixed.\n\n## Follow-ups' },
        { type: 'text', text: '\n- Add tests\n- Deploy' },
      ],
    }
    const stripped = stripFollowUpsFromMessage(msg)
    expect(stripped.content_blocks).toEqual([
      { type: 'text', text: 'Done.\n\n## Recap\n\nFixed.' },
    ])
    expect(extractFollowUpsFromMessage(msg)).toEqual(['Add tests', 'Deploy'])
  })
})

describe('extractFollowUpsFromMessage', () => {
  it('reads follow-ups from the combined block text', () => {
    expect(extractFollowUpsFromMessage(assistantMessage(FULL))).toEqual([
      'Add tests for the error path',
      'Deploy to staging',
    ])
  })
})

describe('splitFollowUpReason', () => {
  it('splits a trailing parenthesized why off the action', () => {
    expect(
      splitFollowUpReason(
        'Do the recommended trio (smallest change, covers the reported bug)'
      )
    ).toEqual({
      action: 'Do the recommended trio',
      reason: 'smallest change, covers the reported bug',
    })
  })

  it('uses the last trailing parenthetical when the action has parens too', () => {
    expect(
      splitFollowUpReason('Fix login (OAuth) (covers the reported case)')
    ).toEqual({
      action: 'Fix login (OAuth)',
      reason: 'covers the reported case',
    })
  })

  it('leaves items without a trailing why untouched', () => {
    expect(splitFollowUpReason('Deploy to staging')).toEqual({
      action: 'Deploy to staging',
      reason: null,
    })
  })

  it('does not treat mid-sentence parens as a why', () => {
    expect(splitFollowUpReason('Update (legacy) parser')).toEqual({
      action: 'Update (legacy) parser',
      reason: null,
    })
  })

  it('ignores empty parentheses', () => {
    expect(splitFollowUpReason('Do this ()')).toEqual({
      action: 'Do this ()',
      reason: null,
    })
  })
})

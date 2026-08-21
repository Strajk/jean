import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '@/types/chat'
import {
  adjacentNavIndex,
  buildNavNodes,
  lastAssistantMessageIndex,
  NO_REPLY_ASSISTANT_PREVIEW,
  WAITING_ASSISTANT_PREVIEW,
  type NavNode,
} from './chat-nav-utils'

function msg(
  id: string,
  role: 'user' | 'assistant',
  content: string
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

describe('buildNavNodes', () => {
  it('creates one node per user message paired with the following reply', () => {
    const nodes = buildNavNodes([
      msg('u1', 'user', 'First question'),
      msg(
        'a1',
        'assistant',
        'First answer\nmore detail\nline three\nline four'
      ),
      msg('u2', 'user', 'Second question'),
      msg('a2', 'assistant', 'Second answer'),
    ])

    expect(nodes).toEqual<NavNode[]>([
      {
        index: 0,
        id: 'u1',
        userPreview: 'First question',
        // Only the first three non-empty lines are kept.
        assistantPreview: 'First answer\nmore detail\nline three',
      },
      {
        index: 2,
        id: 'u2',
        userPreview: 'Second question',
        assistantPreview: 'Second answer',
      },
    ])
  })

  it('uses the first non-empty line of a multi-line prompt', () => {
    const nodes = buildNavNodes([
      msg('u1', 'user', '\n\n  Real prompt line  \nsecond line'),
      msg('a1', 'assistant', 'reply'),
    ])
    expect(nodes[0]?.userPreview).toBe('Real prompt line')
  })

  it('strips attachment markers and hidden prompt metadata', () => {
    const nodes = buildNavNodes([
      msg(
        'u1',
        'user',
        'Fix the bug [Image attached: /tmp/a.png - Use the Read tool to view this image]\n\n<!-- jean-prompt:%7B%22v%22%3A1%7D -->'
      ),
      msg('a1', 'assistant', 'done'),
    ])
    expect(nodes[0]?.userPreview).toBe('Fix the bug')
  })

  it('falls back to text content_blocks when content is empty', () => {
    // Some messages carry only content_blocks (no top-level content string);
    // the preview must still derive from the block text.
    const userOnlyBlocks: ChatMessage = {
      id: 'u1',
      session_id: 'session-1',
      role: 'user',
      content: '',
      timestamp: 1,
      tool_calls: [],
      content_blocks: [
        { type: 'thinking', thinking: 'ignored' },
        { type: 'user_input', text: 'Prompt from block' },
      ],
    }
    const assistantOnlyBlocks: ChatMessage = {
      id: 'a1',
      session_id: 'session-1',
      role: 'assistant',
      content: '',
      timestamp: 2,
      tool_calls: [],
      content_blocks: [{ type: 'text', text: 'Reply from block' }],
    }
    const nodes = buildNavNodes([userOnlyBlocks, assistantOnlyBlocks])
    expect(nodes[0]?.userPreview).toBe('Prompt from block')
    expect(nodes[0]?.assistantPreview).toBe('Reply from block')
  })

  it('marks the last unanswered prompt as waiting', () => {
    const nodes = buildNavNodes([
      msg('u1', 'user', 'Answered'),
      msg('a1', 'assistant', 'reply'),
      msg('u2', 'user', 'Pending, no reply'),
    ])
    expect(nodes[1]?.assistantPreview).toBe(WAITING_ASSISTANT_PREVIEW)
  })

  it('marks an older unanswered prompt as no reply', () => {
    const nodes = buildNavNodes([
      msg('u1', 'user', 'No reply here'),
      msg('u2', 'user', 'This one gets the reply'),
      msg('a1', 'assistant', 'reply'),
    ])
    expect(nodes[0]?.assistantPreview).toBe(NO_REPLY_ASSISTANT_PREVIEW)
    expect(nodes[1]?.assistantPreview).toBe('reply')
  })

  it('prefers the Recap section over the leading assistant prose', () => {
    const nodes = buildNavNodes([
      msg('u1', 'user', 'Fix auth'),
      msg(
        'a1',
        'assistant',
        "I'll look at the redirect next.\n\n## Recap\n\nFixed the auth redirect.\n\n- Added a test\n\n### How to test\n\nbun test\n\n<notification-recap>Fixed auth.</notification-recap>"
      ),
    ])
    expect(nodes[0]?.assistantPreview).toBe(
      'Fixed the auth redirect.\n- Added a test'
    )
  })

  it('finds a Recap section in content_blocks when top-level content has none', () => {
    const nodes = buildNavNodes([
      msg('u1', 'user', 'Fix auth'),
      {
        ...msg('a1', 'assistant', "I'll look next."),
        content_blocks: [
          { type: 'text', text: "I'll look next." },
          {
            type: 'text',
            text: '## Recap\n\nFixed the auth redirect.',
          },
        ],
      },
    ])
    expect(nodes[0]?.assistantPreview).toBe('Fixed the auth redirect.')
  })

  it('returns an empty list when there are no user messages', () => {
    expect(buildNavNodes([msg('a1', 'assistant', 'hi')])).toEqual([])
  })
})

describe('adjacentNavIndex', () => {
  const nodes: NavNode[] = [
    { index: 0, id: 'a', userPreview: '', assistantPreview: '' },
    { index: 2, id: 'b', userPreview: '', assistantPreview: '' },
    { index: 5, id: 'c', userPreview: '', assistantPreview: '' },
  ]

  it('moves to the next/previous landmark by source index', () => {
    expect(adjacentNavIndex(nodes, 2, 'next')).toBe(5)
    expect(adjacentNavIndex(nodes, 2, 'prev')).toBe(0)
  })

  it('clamps at the ends', () => {
    expect(adjacentNavIndex(nodes, 5, 'next')).toBeNull()
    expect(adjacentNavIndex(nodes, 0, 'prev')).toBeNull()
  })

  it('enters from the correct end when nothing is active', () => {
    expect(adjacentNavIndex(nodes, -1, 'next')).toBe(0)
    expect(adjacentNavIndex(nodes, -1, 'prev')).toBe(5)
  })

  it('returns null for an empty landmark list', () => {
    expect(adjacentNavIndex([], -1, 'next')).toBeNull()
  })
})

describe('lastAssistantMessageIndex', () => {
  it('returns the most recent assistant message', () => {
    expect(
      lastAssistantMessageIndex([
        msg('u1', 'user', 'q1'),
        msg('a1', 'assistant', 'a1'),
        msg('u2', 'user', 'q2'),
        msg('a2', 'assistant', 'a2'),
      ])
    ).toBe(3)
  })

  it('returns null when there is no assistant message', () => {
    expect(lastAssistantMessageIndex([msg('u1', 'user', 'q')])).toBeNull()
  })
})

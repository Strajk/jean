// [strajk-fork] Landmark helpers for the chat message navigation trail +
// prev/next-user-message shortcuts. See xx-chat-message-navigation.md.
//
// Kept as pure functions (no DOM) so the landmark derivation and prev/next
// adjacency are unit-testable independently of the React component that renders
// the trail and does the scroll-position tracking.
import type { ChatMessage } from '@/types/chat'
import {
  parsePlainTextPromptMetadata,
  stripAllMarkers,
} from './message-content-utils'
import { extractRecapSection } from './recap-utils'

/** Dispatched by the conversation-minimap keybinding. See xx-chat-minimap.md. */
export const TOGGLE_CHAT_MINIMAP_EVENT = 'toggle-chat-minimap'

/** Jump to the last prose block of the latest assistant reply. */
export const JUMP_LAST_ASSISTANT_TEXT_EVENT = 'jump-last-assistant-text'

/** One navigable landmark: a user prompt paired with the reply that followed. */
export interface NavNode {
  /** Index into the source messages array (matches the scroll primitive). */
  index: number
  /** Message id — also the DOM anchor id (`data-message-anchor-id`). */
  id: string
  /** First line of the user prompt, cleaned of attachment markers. */
  userPreview: string
  /**
   * First few lines of the assistant reply (Recap body when present), or a
   * waiting / no-reply placeholder when there is no reply yet.
   */
  assistantPreview: string
}

/** How many leading lines of the assistant reply to keep for the preview. */
const ASSISTANT_PREVIEW_LINES = 3

/** Last user prompt with no assistant message yet. */
export const WAITING_ASSISTANT_PREVIEW = 'waiting…'

/** Older user prompt that never got a reply (a later prompt followed). */
export const NO_REPLY_ASSISTANT_PREVIEW = 'no reply'

export function isPlaceholderAssistantPreview(text: string): boolean {
  return (
    text === WAITING_ASSISTANT_PREVIEW || text === NO_REPLY_ASSISTANT_PREVIEW
  )
}

const HOW_TO_TEST_HEADING_RE = /^###\s+How to test\s*$/im
const NOTIFICATION_RECAP_RE =
  /<notification-recap>[\s\S]*?(?:<\/notification-recap>|$)/gi

/** Pull readable plain text out of a message for preview purposes. */
function messageText(message: ChatMessage): string {
  // Prefer the visible content string; fall back to joined text blocks so
  // messages that only carry content_blocks still preview.
  let raw = message.content?.trim() ?? ''
  if (!raw && message.content_blocks) {
    raw = message.content_blocks
      .map(block =>
        block.type === 'text' || block.type === 'user_input' ? block.text : ''
      )
      .filter(Boolean)
      .join('\n')
  }
  // Drop the hidden jean-prompt metadata comment, then the attachment markers.
  const { text } = parsePlainTextPromptMetadata(raw)
  return stripAllMarkers(text).trim()
}

/** First non-empty line of some text. */
function firstLine(text: string): string {
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed) return trimmed
  }
  return ''
}

/** First N non-empty lines of some text, rejoined. */
function firstLines(text: string, n: number): string {
  const lines: string[] = []
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    lines.push(trimmed)
    if (lines.length >= n) break
  }
  return lines.join('\n')
}

/**
 * If the assistant wrote a `## Recap` section, use that body as the preview
 * source (heading / How-to-test / spoken notification tag stripped). Compact
 * view already treats Recap as the turn summary; the trail + minimap should
 * too. See xx-chat-minimap.md.
 */
function recapPreviewSource(text: string): string | null {
  const recap = extractRecapSection(text)
  if (!recap) return null
  let body = recap.replace(/^##\s+Recap\s*$/im, '').trim()
  body = body.replace(NOTIFICATION_RECAP_RE, '').trim()
  const howToTest = HOW_TO_TEST_HEADING_RE.exec(body)
  if (howToTest) body = body.slice(0, howToTest.index).trim()
  return body || null
}

function assistantPreviewText(message: ChatMessage): string {
  const text = messageText(message)
  const recapBody = recapPreviewSource(text)
  if (recapBody) return firstLines(recapBody, ASSISTANT_PREVIEW_LINES)
  for (const block of message.content_blocks ?? []) {
    if (block.type !== 'text' || !block.text.trim()) continue
    const fromBlock = recapPreviewSource(block.text)
    if (fromBlock) return firstLines(fromBlock, ASSISTANT_PREVIEW_LINES)
  }
  return firstLines(text, ASSISTANT_PREVIEW_LINES)
}

/**
 * Build the ordered landmark list from a message array: one node per user
 * message, each paired with the text of the next assistant message.
 */
export function buildNavNodes(messages: ChatMessage[]): NavNode[] {
  const nodes: NavNode[] = []
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]
    if (message?.role !== 'user') continue

    // Find the assistant reply that follows this prompt.
    let assistantPreview = ''
    let foundReply = false
    let laterUser = false
    for (let j = i + 1; j < messages.length; j++) {
      const next = messages[j]
      if (next?.role === 'assistant') {
        foundReply = true
        assistantPreview = assistantPreviewText(next)
        break
      }
      // Stop at the next user message — no reply came in between.
      if (next?.role === 'user') {
        laterUser = true
        break
      }
    }
    if (!foundReply) {
      assistantPreview = laterUser
        ? NO_REPLY_ASSISTANT_PREVIEW
        : WAITING_ASSISTANT_PREVIEW
    }

    nodes.push({
      index: i,
      id: message.id,
      userPreview: firstLine(messageText(message)),
      assistantPreview,
    })
  }
  return nodes
}

/**
 * Given the currently-active landmark index, return the index to jump to for a
 * prev/next move, or null if there's nowhere to go in that direction.
 *
 * When nothing is active yet (activeIndex not found among the nodes), "next"
 * lands on the first landmark and "prev" on the last — a sensible entry point
 * from either end.
 */
export function adjacentNavIndex(
  nodes: NavNode[],
  activeIndex: number,
  direction: 'prev' | 'next'
): number | null {
  if (nodes.length === 0) return null
  const first = nodes[0]
  const last = nodes[nodes.length - 1]
  const pos = nodes.findIndex(node => node.index === activeIndex)

  if (direction === 'next') {
    if (pos === -1) return first ? first.index : null
    const next = nodes[pos + 1]
    return next ? next.index : null
  }
  if (pos === -1) return last ? last.index : null
  const prev = nodes[pos - 1]
  return prev ? prev.index : null
}

/** Index of the most recent assistant message, or null if there is none. */
export function lastAssistantMessageIndex(
  messages: ChatMessage[]
): number | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === 'assistant') return i
  }
  return null
}

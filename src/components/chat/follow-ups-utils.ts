import type { ChatMessage, ContentBlock } from '@/types/chat'
import { coalesceContentBlocks } from './tool-call-utils'

// [STRAJK FORK] Parse the `## Follow-ups` section the user's global recap
// instruction appends after `## Recap`. See xx-recap-followups.md. Each line
// is a self-contained next action; we surface them as clickable chips so a click
// prefills the chat input instead of the user retyping the suggestion.
// Optional trailing colon: models often write `## Follow-ups:`.
export const FOLLOWUPS_HEADING_RE = /^##\s+Follow-ups:?\s*$/im

// The spoken `<notification-recap>` block is meant for the stop hook, not for
// display. It is stripped from rendered assistant text so the raw tag never
// leaks into the chat as visible prose.
const NOTIFICATION_RECAP_RE =
  /\n*<notification-recap>[\s\S]*?(?:<\/notification-recap>|$)\s*$/i

const NOTIFICATION_RECAP_ANYWHERE_RE =
  /<notification-recap>[\s\S]*?(?:<\/notification-recap>|$)/gi

// Matches a single list item line: `- `, `* `, `+ `, or `1.` / `1)`.
const BULLET_LINE_RE = /^\s*(?:[-*+]|\d+[.)])\s+(.+?)\s*$/

function followUpsBlock(text: string): string | null {
  const match = FOLLOWUPS_HEADING_RE.exec(text)
  if (!match) return null
  const afterHeading = match.index + match[0].length
  const rest = text.slice(afterHeading)
  // Follow-ups is the last markdown section; a subsequent heading (if any) ends it.
  const nextHeading = /^#{1,2}\s+/m.exec(rest)
  return nextHeading ? rest.slice(0, nextHeading.index) : rest
}

/**
 * Extract the follow-up action strings from an assistant message's text.
 * Returns each non-empty line under the `## Follow-ups` heading (bullets or
 * the instruction's bare "one decision per line" form).
 */
export function extractFollowUps(text: string): string[] {
  const block = followUpsBlock(text)
  if (block == null) return []
  // Drop the spoken tag so its inner sentence never becomes a chip.
  const withoutSpoken = block.replace(NOTIFICATION_RECAP_ANYWHERE_RE, '')

  const items: string[] = []
  for (const line of withoutSpoken.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const bullet = BULLET_LINE_RE.exec(line)
    const cleaned = stripBulletMarkdown(bullet?.[1] ?? trimmed)
    if (cleaned) items.push(cleaned)
  }
  return items
}

// The recap instruction writes each follow-up as `Action (why I'd pick this)`.
// The trailing parenthetical is display markup for the chip, not part of the
// action label — strip the parens and render the why more subtly. Nested
// parens in the reason are not expected (the why is ~10 words).
const TRAILING_REASON_RE = /^(.*?)\s*\(([^)]+)\)\s*$/

export function splitFollowUpReason(item: string): {
  action: string
  reason: string | null
} {
  const match = TRAILING_REASON_RE.exec(item)
  const action = match?.[1]?.trim()
  const reason = match?.[2]?.trim()
  if (!action || !reason) {
    return { action: item, reason: null }
  }
  return { action, reason }
}

// Follow-up bullets are plain imperative actions; strip the light markdown that
// sometimes wraps them (bold/italic/inline-code/surrounding quotes) so the chip
// label and the prefilled prompt are clean plain text.
function stripBulletMarkdown(text: string): string {
  let s = text.trim()
  // Unwrap a fully-wrapped bullet: **...**, *...*, `...`, "...", '...'
  const wrappers: [string, string][] = [
    ['**', '**'],
    ['`', '`'],
    ['"', '"'],
    ["'", "'"],
  ]
  for (const [open, close] of wrappers) {
    if (
      s.length > open.length + close.length &&
      s.startsWith(open) &&
      s.endsWith(close)
    ) {
      s = s.slice(open.length, s.length - close.length).trim()
    }
  }
  return s
}

/** Remove the `## Follow-ups` section (and any trailing notification-recap). */
export function stripFollowUpsFromText(text: string): string {
  let result = text
  const match = FOLLOWUPS_HEADING_RE.exec(result)
  if (match) {
    const start = match.index
    const afterHeading = start + match[0].length
    const rest = result.slice(afterHeading)
    const nextHeading = /^#{1,2}\s+/m.exec(rest)
    const before = result.slice(0, start).trimEnd()
    const after = nextHeading
      ? result.slice(afterHeading + nextHeading.index)
      : ''
    result = after ? `${before}\n\n${after}`.trim() : before
  }
  // Strip the spoken recap tag whether or not follow-ups were present.
  result = result.replace(NOTIFICATION_RECAP_RE, '').trimEnd()
  return result
}

function transformBlockText(text: string): string | null {
  if (!FOLLOWUPS_HEADING_RE.test(text) && !NOTIFICATION_RECAP_RE.test(text)) {
    return null
  }
  return stripFollowUpsFromText(text)
}

/**
 * Return a clone of `message` with the `## Follow-ups` section and the spoken
 * `<notification-recap>` block removed from all text (they are surfaced as
 * clickable chips / consumed by the stop hook, not rendered inline).
 */
export function stripFollowUpsFromMessage(message: ChatMessage): ChatMessage {
  const blocks = message.content_blocks
  let changed = false
  let newBlocks: ContentBlock[] | undefined
  if (blocks && blocks.length > 0) {
    // Consecutive text deltas (common in persisted streams) must be merged
    // before stripping: heading in one block + bullets in the next would
    // otherwise leave the bullets as raw markdown while extract still finds
    // chips from the joined text.
    newBlocks = []
    for (const block of coalesceContentBlocks(blocks)) {
      if (block?.type === 'text') {
        const stripped = transformBlockText(block.text)
        if (stripped !== null) {
          changed = true
          if (stripped) newBlocks.push({ ...block, text: stripped })
        } else {
          newBlocks.push(block)
        }
      } else {
        newBlocks.push(block)
      }
    }
  }
  let newContent = message.content
  if (newContent) {
    const stripped = transformBlockText(newContent)
    if (stripped !== null && stripped !== newContent) {
      newContent = stripped
      changed = true
    }
  }
  if (!changed) return message
  return {
    ...message,
    ...(newBlocks ? { content_blocks: newBlocks } : {}),
    ...(newContent !== message.content ? { content: newContent } : {}),
  }
}

function assistantTextParts(message: ChatMessage): string[] {
  const texts: string[] = []
  for (const block of coalesceContentBlocks(message.content_blocks ?? [])) {
    if (block?.type === 'text' && block.text.trim()) {
      texts.push(block.text)
    }
  }
  if (texts.length === 0 && message.content?.trim()) {
    texts.push(message.content)
  }
  return texts
}

/** Extract follow-ups from a message's combined assistant text. */
export function extractFollowUpsFromMessage(message: ChatMessage): string[] {
  return extractFollowUps(assistantTextParts(message).join('\n\n'))
}

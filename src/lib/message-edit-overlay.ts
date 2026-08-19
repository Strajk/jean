// [STRAJK FORK] Display-only message edits. See xx-edit-message-overlay.md.
import type { ChatMessage } from '@/types/chat'

export interface MessageRewritePreset {
  id: string
  label: string
  instruction: string
}

export const MESSAGE_REWRITE_PRESETS: MessageRewritePreset[] = [
  {
    id: 'shorter',
    label: 'Shorter',
    instruction:
      'Make this shorter. Keep the meaning and any important names, paths, or commands. Drop filler and repetition.',
  },
  {
    id: 'implementation-last',
    label: 'Implementation last',
    instruction:
      'Rewrite so the conclusion / what to do is first, then context, then implementation detail last. Keep the facts.',
  },
  {
    id: 'examples',
    label: 'Add examples',
    instruction:
      'Keep the existing content and add a few concrete examples where they would make this easier to understand.',
  },
  {
    id: 'plain',
    label: 'Plain language',
    instruction:
      'Rewrite in plain language. Keep technical terms that matter, but drop jargon and hedging.',
  },
  {
    id: 'bullets',
    label: 'Bullets',
    instruction:
      'Rewrite as a tight bullet list. Keep the same facts. Do not invent new items.',
  },
]

/** Visible prose for a message — user bubble text, or assistant text blocks. */
export function originalMessageProse(message: ChatMessage): string {
  if (message.role === 'user') {
    return message.content
  }
  const fromContent = message.content.trim()
  if (fromContent) return message.content
  return (message.content_blocks ?? [])
    .flatMap(block => (block.type === 'text' ? [block.text] : []))
    .join('\n')
}

export function displayedMessageProse(
  message: ChatMessage,
  overlay: string | undefined
): string {
  return overlay ?? originalMessageProse(message)
}

/** Saving text that matches the original should drop the overlay. */
export function overlayAfterSave(
  original: string,
  next: string
): string | undefined {
  return next === original ? undefined : next
}

export function queryTerms(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(term => term.length > 0)
}

export function textMatchesQuery(text: string, query: string): boolean {
  const terms = queryTerms(query)
  if (terms.length === 0) return false
  const haystack = text.toLowerCase()
  return terms.every(term => haystack.includes(term))
}

export function overlaySnippet(
  text: string,
  query: string,
  radius = 64
): string {
  const terms = queryTerms(query)
  const haystack = text.toLowerCase()
  const first = terms
    .map(term => haystack.indexOf(term))
    .filter(index => index >= 0)
    .sort((a, b) => a - b)[0]
  if (first == null) {
    return text.slice(0, radius * 2)
  }
  const start = Math.max(0, first - radius)
  const end = Math.min(text.length, first + radius)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < text.length ? '…' : ''
  return `${prefix}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${suffix}`
}

export interface OverlaySearchHit {
  sessionId: string
  snippet: string
}

export function overlaySearchHits(
  overlays: Record<string, Record<string, string>>,
  query: string
): OverlaySearchHit[] {
  const hits: OverlaySearchHit[] = []
  for (const [sessionId, messages] of Object.entries(overlays)) {
    for (const text of Object.values(messages)) {
      if (textMatchesQuery(text, query)) {
        hits.push({ sessionId, snippet: overlaySnippet(text, query) })
      }
    }
  }
  return hits
}

export function mergeOverlayHitsIntoSearch<
  T extends {
    sessionId: string
    matchCount: number
    matches: { role: string; snippet: string }[]
    worktreeId: string
    sessionName: string
    updatedAt: number
  },
>(results: T[], hits: OverlaySearchHit[]): T[] {
  if (hits.length === 0) return results
  const merged = results.map(result => ({ ...result }))
  const bySession = new Map(merged.map(result => [result.sessionId, result]))

  for (const hit of hits) {
    const existing = bySession.get(hit.sessionId)
    if (existing) {
      if (!existing.matches.some(match => match.snippet === hit.snippet)) {
        existing.matches = [
          { role: 'assistant', snippet: hit.snippet },
          ...existing.matches,
        ].slice(0, 3)
        existing.matchCount += 1
      }
      continue
    }
    const created = {
      sessionId: hit.sessionId,
      worktreeId: '',
      sessionName: '',
      matchCount: 1,
      matches: [{ role: 'assistant', snippet: hit.snippet }],
      updatedAt: Date.now(),
    } as T
    merged.push(created)
    bySession.set(hit.sessionId, created)
  }
  return merged
}

// [STRAJK FORK] Derived index of http(s) URLs in the current session transcript.
// See .strajk/customizations/xx-session-references.md.
//
// Find + scan: not a second scratchpad. We only look at visible user/assistant
// text (never thinking or tool dumps), dedupe by canonical URL, and group by
// host. The panel merges the live chat window with a full on-disk transcript
// fetch so older (not-yet-scrolled) runs still appear.

import type { ChatMessage } from '@/types/chat'
import { findTextLinks } from './linkified-text'

const TRACKING_PARAM =
  /^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|igshid$|_ga$|ref$)/i

export const REFERENCES_JUMP_EVENT = 'references:jump-to-message'

export interface SessionReference {
  /** First-seen href — open this, don't invent a rewritten URL. */
  href: string
  canonical: string
  label: string
  host: string
  count: number
  /** First message that mentioned this URL (jump target). */
  messageId: string
  role: ChatMessage['role']
}

export interface SessionReferenceGroup {
  host: string
  items: SessionReference[]
}

export interface ReferencesJumpDetail {
  messageId: string
}

/** Visible transcript text only — skip thinking / tool blocks. */
export function visibleMessageText(message: ChatMessage): string {
  if (message.role === 'user') return message.content
  const content = message.content.trim()
  if (content) return message.content
  return (message.content_blocks ?? [])
    .flatMap(block => (block.type === 'text' ? [block.text] : []))
    .join('\n')
}

export function canonicalizeUrl(href: string): string | null {
  try {
    const url = new URL(href)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    url.hostname = url.hostname.toLowerCase()
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAM.test(key)) url.searchParams.delete(key)
    }
    if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
      url.pathname = url.pathname.slice(0, -1)
    }
    return url.toString()
  } catch {
    return null
  }
}

export function referenceLabel(href: string, markdownLabel: string): string {
  const trimmed = markdownLabel.trim()
  if (trimmed && trimmed !== href && !/^https?:\/\//i.test(trimmed)) {
    return trimmed
  }
  try {
    const url = new URL(href)
    const path = decodeURIComponent(url.pathname)
    if (path && path !== '/') {
      return path.length > 80 ? `${path.slice(0, 77)}…` : path
    }
    return url.hostname
  } catch {
    return href
  }
}

/**
 * Disk transcript is the full history; the live chat cache is only the
 * currently loaded run window (plus in-flight streaming). Live wins on id
 * collision so a still-streaming assistant message stays current.
 */
export function mergeTranscriptMessages(
  disk: ChatMessage[],
  live: ChatMessage[]
): ChatMessage[] {
  if (disk.length === 0) return live
  if (live.length === 0) return disk

  const liveById = new Map(live.map(message => [message.id, message]))
  const diskIds = new Set(disk.map(message => message.id))
  const merged = disk.map(message => liveById.get(message.id) ?? message)
  const extras = live.filter(message => !diskIds.has(message.id))
  return extras.length === 0 ? merged : [...merged, ...extras]
}

export function collectSessionReferences(
  messages: ChatMessage[]
): SessionReferenceGroup[] {
  const byCanonical = new Map<string, SessionReference>()
  const hostOrder: string[] = []

  for (const message of messages) {
    const text = visibleMessageText(message)
    if (!text) continue
    for (const link of findTextLinks(text)) {
      const canonical = canonicalizeUrl(link.href)
      if (!canonical) continue
      const existing = byCanonical.get(canonical)
      if (existing) {
        existing.count += 1
        continue
      }
      let host = 'other'
      try {
        host = new URL(link.href).hostname.toLowerCase()
      } catch {
        // keep fallback
      }
      if (!hostOrder.includes(host)) hostOrder.push(host)
      byCanonical.set(canonical, {
        href: link.href,
        canonical,
        label: referenceLabel(link.href, link.label),
        host,
        count: 1,
        messageId: message.id,
        role: message.role,
      })
    }
  }

  return hostOrder.map(host => ({
    host,
    items: [...byCanonical.values()].filter(item => item.host === host),
  }))
}

export function flattenReferenceHrefs(
  groups: SessionReferenceGroup[]
): string[] {
  return groups.flatMap(group => group.items.map(item => item.href))
}

export function dispatchJumpToMessage(messageId: string): void {
  window.dispatchEvent(
    new CustomEvent<ReferencesJumpDetail>(REFERENCES_JUMP_EVENT, {
      detail: { messageId },
    })
  )
}

function flashNavTarget(el: HTMLElement): void {
  el.classList.remove('jean-nav-flash')
  void el.offsetWidth
  el.classList.add('jean-nav-flash')
  window.setTimeout(() => el.classList.remove('jean-nav-flash'), 1300)
}

/**
 * Scroll to the last visible prose block of an assistant message (or the live
 * streaming turn). Best-effort: retries while the lazy list expands. See
 * xx-chat-message-navigation.md.
 */
export function scrollToLastAssistantTextPart(
  viewport: HTMLElement | null,
  messageId?: string | null
): void {
  if (!viewport) return
  let tries = 0
  const attempt = () => {
    const scoped = messageId
      ? viewport.querySelector<HTMLElement>(
          `[data-message-id="${CSS.escape(messageId)}"], [data-message-anchor-id="${CSS.escape(messageId)}"]`
        )
      : viewport.querySelector<HTMLElement>('[data-streaming-assistant]')
    const root = scoped ?? viewport
    const parts = root.querySelectorAll<HTMLElement>(
      '[data-assistant-text-part]'
    )
    const el = parts[parts.length - 1] ?? scoped
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      flashNavTarget(el)
      return
    }
    if (tries++ < 5) window.setTimeout(attempt, 60)
  }
  requestAnimationFrame(attempt)
}

/** Flash the message bubble after a jump; retry while the list window expands. */
export function flashMessageInViewport(
  viewport: HTMLElement | null,
  messageId: string
): void {
  if (!viewport) return
  let tries = 0
  const attempt = () => {
    const container = viewport.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(messageId)}"]`
    )
    // User prompts wrap the bubble plus a labeled-actions row (Copy, Restore)
    // underneath. lastElementChild is that copy row — flash the marked bubble
    // so the yellow ring hugs the prompt, not the buttons.
    const el =
      container?.querySelector<HTMLElement>('[data-message-bubble]') ??
      container
    if (el) {
      flashNavTarget(el)
      return
    }
    if (tries++ < 5) window.setTimeout(attempt, 60)
  }
  requestAnimationFrame(attempt)
}

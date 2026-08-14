import { useMemo, type ReactNode } from 'react'

/**
 * User prompts stay plain text (no markdown headings/lists), but http(s) URLs
 * and `[label](url)` links should still be clickable like assistant replies.
 * External clicks are handled by `useExternalLinkInterceptor`.
 */
const MARKDOWN_LINK_RE = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi
const RAW_URL_RE = /https?:\/\/[^\s<>"'`]+/gi
const TRAILING_UNSAFE = /[),.;:!?]+$/

export interface TextLink {
  start: number
  end: number
  href: string
  label: string
}

function isSafeHttpUrl(href: string): boolean {
  try {
    const url = new URL(href)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function countChar(value: string, char: string): number {
  let count = 0
  for (const current of value) {
    if (current === char) count += 1
  }
  return count
}

/** Peel sentence punctuation and unmatched closers off a raw URL match. */
export function splitTrailingPunctuation(raw: string): {
  url: string
  trailing: string
} {
  let url = raw
  let trailing = ''

  while (url.length > 0) {
    const last = url[url.length - 1]
    if (!last) break

    if (last === ')' && countChar(url, '(') >= countChar(url, ')')) break
    if (last === ']' && countChar(url, '[') >= countChar(url, ']')) break
    if (last === '}' && countChar(url, '{') >= countChar(url, '}')) break

    if (
      TRAILING_UNSAFE.test(last) ||
      last === ')' ||
      last === ']' ||
      last === '}'
    ) {
      trailing = last + trailing
      url = url.slice(0, -1)
      continue
    }
    break
  }

  return { url, trailing }
}

function overlaps(tokens: TextLink[], start: number, end: number): boolean {
  return tokens.some(token => start < token.end && end > token.start)
}

export function findTextLinks(text: string): TextLink[] {
  const tokens: TextLink[] = []

  MARKDOWN_LINK_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = MARKDOWN_LINK_RE.exec(text)) !== null) {
    const href = match[2] ?? ''
    const label = match[1] ?? href
    if (!isSafeHttpUrl(href)) continue
    tokens.push({
      start: match.index,
      end: match.index + match[0].length,
      href,
      label,
    })
  }

  RAW_URL_RE.lastIndex = 0
  while ((match = RAW_URL_RE.exec(text)) !== null) {
    const { url } = splitTrailingPunctuation(match[0])
    if (!url || !isSafeHttpUrl(url)) continue
    const start = match.index
    const end = start + url.length
    if (overlaps(tokens, start, end)) continue
    tokens.push({ start, end, href: url, label: url })
  }

  return tokens.sort((a, b) => a.start - b.start)
}

const LINK_CLASS = 'underline underline-offset-2 hover:opacity-80'

export function renderLinkifiedText(text: string): ReactNode[] {
  const links = findTextLinks(text)
  if (links.length === 0) return [text]

  const nodes: ReactNode[] = []
  let cursor = 0
  for (const [index, link] of links.entries()) {
    if (link.start > cursor) {
      nodes.push(text.slice(cursor, link.start))
    }
    nodes.push(
      <a
        key={`link-${index}-${link.start}`}
        href={link.href}
        className={LINK_CLASS}
        target="_blank"
        rel="noopener noreferrer"
      >
        {link.label}
      </a>
    )
    cursor = link.end
  }
  if (cursor < text.length) {
    nodes.push(text.slice(cursor))
  }
  return nodes
}

export function LinkifiedText({ text }: { text: string }) {
  const nodes = useMemo(() => renderLinkifiedText(text), [text])
  return <>{nodes}</>
}

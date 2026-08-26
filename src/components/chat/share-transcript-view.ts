export interface SharedTool {
  name: string
  target?: string
}

export interface SharedEntry {
  id: string
  type: 'user' | 'assistant'
  text: string
  timestamp: number
  tools?: SharedTool[]
}

export interface ShareTurn {
  id: string
  user?: SharedEntry
  assistants: SharedEntry[]
}

export function groupShareTurns(entries: SharedEntry[]): ShareTurn[] {
  const turns: ShareTurn[] = []
  let current: ShareTurn | null = null
  for (const entry of entries) {
    if (entry.type === 'user') {
      current = { id: entry.id, user: entry, assistants: [] }
      turns.push(current)
      continue
    }
    if (!current) {
      current = { id: entry.id, assistants: [] }
      turns.push(current)
    }
    current.assistants.push(entry)
  }
  return turns
}

const FILE_EXT =
  /\.(ts|tsx|js|jsx|mjs|cjs|rs|py|go|rb|php|swift|kt|java|c|h|cc|cpp|hpp|cs|md|json|toml|yaml|yml|css|scss|html|vue|svelte|sql|sh|zsh|bash|txt|lock|xml)$/i
const SHELL_NOISE = /[|;$`'"\n<>]/
const FILE_BASENAME = /^[A-Za-z0-9._@+-]+$/

function looksLikePath(value: string): boolean {
  if (/^https?:\/\//i.test(value)) return false
  return /[/\\]/.test(value) || FILE_EXT.test(value)
}

export function isSaneShareFilePath(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed || trimmed.startsWith('#')) return false
  if (SHELL_NOISE.test(trimmed) || /\s/.test(trimmed)) return false
  if (!looksLikePath(trimmed)) return false
  const last =
    trimmed.replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? ''
  return FILE_BASENAME.test(last)
}

function pathFromToolTarget(target: string): string | null {
  const trimmed = target.trim()
  if (!trimmed) return null
  const afterIn = trimmed.includes(' in ')
    ? trimmed.slice(trimmed.lastIndexOf(' in ') + 4).trim()
    : trimmed
  if (!isSaneShareFilePath(afterIn)) return null
  return afterIn.replace(/^…\//, '')
}

export function toolsInTurn(turn: ShareTurn): SharedTool[] {
  return turn.assistants.flatMap(entry => entry.tools ?? [])
}

export function collectTouchedFiles(tools: SharedTool[]): string[] {
  const seen = new Set<string>()
  const files: string[] = []
  for (const tool of tools) {
    if (!tool.target) continue
    const path = pathFromToolTarget(tool.target)
    if (!path) continue
    const key = fileLabel(path).toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    files.push(path)
  }
  return files
}

export function fileLabel(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts[parts.length - 1] ?? path
}

export const SHARE_TOOL_CHIP_LIMIT = 6
export const SHARE_FILES_LIMIT = 12

export interface CollapsedShareTool {
  name: string
  target?: string
  count: number
}

export function normalizeShareToolTarget(
  target?: string
): string | undefined {
  const trimmed = target?.trim()
  if (!trimmed || trimmed === ':' || trimmed === '-') return undefined
  return trimmed
}

export function collapseShareTools(tools: SharedTool[]): CollapsedShareTool[] {
  const groups: CollapsedShareTool[] = []
  const indexByKey = new Map<string, number>()
  for (const tool of tools) {
    const target = normalizeShareToolTarget(tool.target)
    const key = target ? `${tool.name}\0${target}` : tool.name
    const existing = indexByKey.get(key)
    if (existing !== undefined) {
      const group = groups[existing]
      if (group) group.count += 1
      continue
    }
    indexByKey.set(key, groups.length)
    groups.push({ name: tool.name, target, count: 1 })
  }
  return groups
}

export function partitionShareFiles(files: string[]): {
  shown: string[]
  hidden: number
} {
  if (files.length <= SHARE_FILES_LIMIT) {
    return { shown: files, hidden: 0 }
  }
  return {
    shown: files.slice(0, SHARE_FILES_LIMIT),
    hidden: files.length - SHARE_FILES_LIMIT,
  }
}

export function formatShareRelativeTime(
  timestamp: number,
  now: number = Date.now()
): string {
  if (!timestamp) return ''
  const ms = timestamp > 1e12 ? timestamp : timestamp * 1000
  const delta = Math.max(0, now - ms)
  const mins = Math.round(delta / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  if (days < 7) return `${days}d ago`
  return new Date(ms).toLocaleDateString()
}

export function formatShareExpiry(
  expiresAt?: number | null,
  now: number = Date.now()
): string | null {
  if (!expiresAt) return 'until Jean quits'
  const ms = expiresAt > 1e12 ? expiresAt : expiresAt * 1000
  const remaining = ms - now
  if (remaining <= 0) return 'expired'
  const mins = Math.round(remaining / 60_000)
  if (mins < 90) return `expires in ${mins}m`
  const hours = Math.round(mins / 60)
  if (hours < 40) return `expires in ${hours}h`
  return `expires in ${Math.round(hours / 24)}d`
}

export function partitionShareTools<T>(
  tools: T[],
  expanded: boolean
): { shown: T[]; hidden: number } {
  if (expanded || tools.length <= SHARE_TOOL_CHIP_LIMIT) {
    return { shown: tools, hidden: 0 }
  }
  return {
    shown: tools.slice(0, SHARE_TOOL_CHIP_LIMIT),
    hidden: tools.length - SHARE_TOOL_CHIP_LIMIT,
  }
}

/** Hash fragment / element id. Prefix so a UUID that starts with a digit is a valid CSS id. */
export const SHARE_PERMALINK_PREFIX = 'm-'

export function sharePermalinkId(messageId: string): string {
  return `${SHARE_PERMALINK_PREFIX}${messageId}`
}

export function parseSharePermalinkHash(hash: string): string | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash
  if (!raw.startsWith(SHARE_PERMALINK_PREFIX)) return null
  const id = raw.slice(SHARE_PERMALINK_PREFIX.length)
  return id.length > 0 ? id : null
}

export function sharePermalinkUrl(
  messageId: string,
  loc: { origin: string; pathname: string } = window.location
): string {
  const path = loc.pathname.replace(/\/+$/, '') || '/'
  return `${loc.origin}${path}#${sharePermalinkId(messageId)}`
}

import type { ToolCall } from '@/types/chat'

function splitCommandWords(
  command: string,
  options: { posixBackslashEscapes: boolean }
): string[] | null {
  const words: string[] = []
  let current = ''
  let quote: 'single' | 'double' | null = null

  for (let i = 0; i < command.length; i++) {
    const ch = command.charAt(i)

    if (quote === 'single') {
      if (ch === "'") {
        quote = null
      } else {
        current += ch
      }
      continue
    }

    if (quote === 'double') {
      if (ch === '"') {
        quote = null
        continue
      }
      if (options.posixBackslashEscapes && ch === '\\') {
        const next = command[i + 1]
        if (next && ['"', '\\', '$', '`', '\n'].includes(next)) {
          current += next
          i++
        } else {
          current += ch
        }
        continue
      }
      current += ch
      continue
    }

    if (/\s/.test(ch)) {
      if (current.length > 0) {
        words.push(current)
        current = ''
      }
      continue
    }

    if (ch === "'") {
      quote = 'single'
      continue
    }
    if (ch === '"') {
      quote = 'double'
      continue
    }
    if (options.posixBackslashEscapes && ch === '\\') {
      const next = command[i + 1]
      if (next) {
        current += next
        i++
      } else {
        current += ch
      }
      continue
    }
    current += ch
  }

  if (quote) return null
  if (current.length > 0) words.push(current)
  return words
}

function basename(path: string): string {
  const normalized = path.replace(/\\/g, '/')
  return normalized.slice(normalized.lastIndexOf('/') + 1)
}

function extractPosixShellWrappedCommand(command: string): string | undefined {
  const words = splitCommandWords(command.trim(), {
    posixBackslashEscapes: true,
  })
  if (!words || words.length < 3) return undefined

  const shellPath = words[0]
  if (!shellPath) return undefined

  const shell = basename(shellPath)
  if (!['zsh', 'bash', 'sh'].includes(shell)) return undefined

  const commandFlagIndex = words.findIndex(
    word => word === '-c' || word === '-lc'
  )
  if (commandFlagIndex === -1) return undefined

  const script = words[commandFlagIndex + 1]
  return script && script.trim().length > 0 ? script : undefined
}

function extractPowerShellWrappedCommand(command: string): string | undefined {
  const words = splitCommandWords(command.trim(), {
    posixBackslashEscapes: false,
  })
  if (!words || words.length < 3) return undefined

  const shellPath = words[0]
  if (!shellPath) return undefined

  const shell = basename(shellPath).toLowerCase()
  if (!['powershell', 'powershell.exe', 'pwsh', 'pwsh.exe'].includes(shell)) {
    return undefined
  }

  const commandFlagIndex = words.findIndex(word => {
    const normalized = word.toLowerCase()
    return (
      normalized === '-command' || normalized === '-c' || normalized === '/c'
    )
  })
  if (commandFlagIndex === -1) return undefined

  const script = words[commandFlagIndex + 1]
  return script && script.trim().length > 0 ? script : undefined
}

export function extractShellWrappedCommand(
  command: string | null | undefined
): string | undefined {
  if (!command) return undefined

  return (
    extractPowerShellWrappedCommand(command) ??
    extractPosixShellWrappedCommand(command) ??
    command
  )
}

export function getDisplayCommand(
  command: string | null | undefined,
  simplifyShellToolCommands: boolean
): string | undefined {
  return simplifyShellToolCommands
    ? extractShellWrappedCommand(command)
    : (command ?? undefined)
}

export interface LeadingCd {
  /** Raw path from the `cd` argument, quotes already stripped. */
  path: string
  /** Short chip label — the last path segment. */
  label: string
  /** Command after the leading `cd <path> &&` / `;`. */
  rest: string
}

/**
 * Peel a leading `cd <dir> &&` / `cd <dir>;` off a shell command.
 *
 * Agents almost always prefix work with an absolute `cd` into the worktree.
 * That path dominates the collapsed one-line pill, so the UI lifts it into a
 * cwd chip and shows `rest` as the command. Returns null when the command is
 * not that shape, or when nothing remains after the `cd` (a bare `cd /path`
 * stays a command, not a chip).
 */
export function extractLeadingCd(
  command: string | null | undefined
): LeadingCd | null {
  if (!command) return null

  const src = command.trimStart()
  if (!src.startsWith('cd')) return null
  if (src.length > 2 && !/\s/.test(src.charAt(2))) return null

  let i = 2
  const skipWs = () => {
    while (i < src.length && /\s/.test(src.charAt(i))) i++
  }
  skipWs()

  // Optional `cd -- /path` and `cd -P` / `cd -L`, in either order.
  while (i < src.length) {
    if (
      src.startsWith('--', i) &&
      (src.length === i + 2 || /\s/.test(src.charAt(i + 2)))
    ) {
      i += 2
      skipWs()
      continue
    }
    if (
      src.charAt(i) === '-' &&
      (src.charAt(i + 1) === 'P' || src.charAt(i + 1) === 'L') &&
      (src.length === i + 2 || /\s/.test(src.charAt(i + 2)))
    ) {
      i += 2
      skipWs()
      continue
    }
    break
  }

  if (i >= src.length) return null

  let path = ''
  const quote = src.charAt(i)
  if (quote === "'" || quote === '"') {
    const end = src.indexOf(quote, i + 1)
    if (end === -1) return null
    path = src.slice(i + 1, end)
    i = end + 1
  } else {
    const start = i
    while (i < src.length) {
      const ch = src.charAt(i)
      if (/\s/.test(ch) || ch === ';' || ch === '&') break
      i++
    }
    path = src.slice(start, i)
  }

  const trimmedPath = path.replace(/[/\\]+$/, '')
  if (!trimmedPath || trimmedPath === '.' || trimmedPath === './') return null

  skipWs()
  if (src.startsWith('&&', i)) {
    i += 2
  } else if (src.charAt(i) === ';') {
    i += 1
  } else {
    return null
  }

  const rest = src.slice(i).trim()
  if (!rest) return null

  const label = basename(trimmedPath)
  if (!label) return null

  return { path, label, rest }
}

export interface CollapsedShellDisplay {
  cwdLabel?: string
  cwdPath?: string
  command?: string
}

/**
 * Collapsed-row shell display: strip backend wrappers, then lift a leading
 * `cd` into a cwd chip so the pill can start on the real command.
 */
export function getCollapsedShellDisplay(
  command: string | null | undefined,
  simplifyShellToolCommands: boolean
): CollapsedShellDisplay {
  const display = getDisplayCommand(command, simplifyShellToolCommands)
  if (!display) return {}

  const leading = extractLeadingCd(display)
  if (!leading) return { command: display }

  return {
    cwdLabel: leading.label,
    cwdPath: leading.path,
    command: leading.rest,
  }
}

export function formatToolInputForDisplay(
  tool: ToolCall,
  simplifyShellToolCommands: boolean
): string {
  if (
    simplifyShellToolCommands &&
    tool.name === 'Bash' &&
    tool.input &&
    typeof tool.input === 'object' &&
    !Array.isArray(tool.input)
  ) {
    const input = tool.input as { command?: unknown }
    if (typeof input.command === 'string') {
      return extractShellWrappedCommand(input.command) ?? input.command
    }
  }

  return typeof tool.input === 'string'
    ? tool.input
    : JSON.stringify(tool.input, null, 2)
}

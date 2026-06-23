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

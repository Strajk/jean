/**
 * Parse and route clickable path refs in assistant markdown.
 *
 * Project-scoped files open in the editor. Home/absolute files outside the
 * project or worktree reveal in Finder — dumping `~/.config/…` into Cursor is
 * the wrong window. Folders never go to the editor: trailing `/`, or
 * extensionless `~` / `~/…` / `/…`, open the folder in Finder. Relative
 * `foo/bar` without a trailing slash stays inert (too close to `owner/repo`).
 */

export interface PathRefFile {
  kind: 'file'
  path: string
  line?: number
}

export interface PathRefFolder {
  kind: 'folder'
  path: string
}

export type PathRef = PathRefFile | PathRefFolder

export interface PathRefEditorAction {
  type: 'editor'
  path: string
  line?: number
}

export interface PathRefFinderAction {
  type: 'finder'
  path: string
  reveal: boolean
}

export type PathRefOpenAction = PathRefEditorAction | PathRefFinderAction

export interface PathRefDiffAction {
  type: 'diff'
  path: string
  worktreePath: string
}

// File-shaped path with a separator AND an extension, optional `:line` or
// `:line-line`. Bare identifiers (`useState`) stay inert.
const FILE_LINE_RE =
  /^([^\s:]+[/\\][^\s:]*?\.[A-Za-z0-9]+)(?::(\d+)(?:-\d+)?)?$/
const ABSOLUTE_PATH_RE = /^(\/|[a-zA-Z]:[\\/])/
// Current-user home only (`~`, `~/…`, `~\…`). `~other/…` is left alone.
const HOME_PREFIX_RE = /^~(?=$|[/\\])/
const HTTP_SCHEME_RE = /^https?:\/\//i
// `www.example.com` — require a second dot so a lone `www.foo` stays inert.
const WWW_HOST_RE = /^www\.[^\s./]+\.[^\s]+/i
const TRAILING_UNSAFE = /[),.;:!?]+$/

export function stripWrappers(input: string): string {
  let s = input.trim()
  for (let i = 0; i < 4; i++) {
    const first = s[0]
    const last = s[s.length - 1]
    if (!first || last === undefined) break
    if (
      (first === '`' && last === '`') ||
      (first === '"' && last === '"') ||
      (first === "'" && last === "'") ||
      (first === '(' && last === ')') ||
      (first === '[' && last === ']') ||
      (first === '<' && last === '>')
    ) {
      s = s.slice(1, -1).trim()
    } else {
      break
    }
  }
  return s
}

function countChar(value: string, char: string): number {
  let count = 0
  for (const current of value) {
    if (current === char) count += 1
  }
  return count
}

/** Peel sentence punctuation and unmatched closers off a raw URL token. */
function splitTrailingUrlPunctuation(raw: string): string {
  let url = raw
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
      url = url.slice(0, -1)
      continue
    }
    break
  }
  return url
}

/**
 * Whole-token http(s) or `www.` URL. Assistants often drop these in fences
 * or inline code (`curl https://…`, `www.example.com`); they must win over
 * file-path matching so `https://github.com/…/src/foo.ts` opens in the
 * browser instead of being treated as a local file. Scheme-less `www.`
 * tokens are opened as `https://www.…`.
 */
export function parseHttpUrl(text: string): string | null {
  const peeled = splitTrailingUrlPunctuation(stripWrappers(text))
  if (!peeled) return null

  let candidate = peeled
  if (HTTP_SCHEME_RE.test(peeled)) {
    // keep the written scheme
  } else if (WWW_HOST_RE.test(peeled)) {
    candidate = `https://${peeled}`
  } else {
    return null
  }

  try {
    const parsed = new URL(candidate)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return candidate
  } catch {
    return null
  }
}

export function parsePathRef(text: string): PathRef | null {
  const trimmed = stripWrappers(text)
  if (!trimmed || parseHttpUrl(trimmed)) return null

  const fileMatch = trimmed.match(FILE_LINE_RE)
  if (fileMatch?.[1]) {
    const lineStr = fileMatch[2]
    return {
      kind: 'file',
      path: fileMatch[1],
      line: lineStr ? Number.parseInt(lineStr, 10) : undefined,
    }
  }

  if (/[/\\]$/.test(trimmed)) {
    const path = trimmed.replace(/[/\\]+$/, '')
    const isHome = HOME_PREFIX_RE.test(trimmed) || path === '~'
    if (!isHome && !path.includes('/') && !path.includes('\\')) return null
    return { kind: 'folder', path: path || '/' }
  }

  if (HOME_PREFIX_RE.test(trimmed) || ABSOLUTE_PATH_RE.test(trimmed)) {
    return { kind: 'folder', path: trimmed }
  }

  return null
}

export function envHomeDir(): string | undefined {
  if (typeof process === 'undefined') return undefined
  return process.env.HOME || process.env.USERPROFILE
}

/** Infer `/Users/name` (or `/home/name`, `C:\Users\name`) from a known absolute path. */
export function inferHomeDir(
  ...roots: (string | undefined)[]
): string | undefined {
  const fromEnv = envHomeDir()
  if (fromEnv) return fromEnv
  for (const root of roots) {
    if (!root) continue
    const unix = root.match(/^(\/(?:Users|home)\/[^/]+)/)
    if (unix?.[1]) return unix[1]
    const win = root.match(/^([A-Za-z]:[\\/]Users[\\/][^\\/]+)/)
    if (win?.[1]) return win[1]
  }
  return undefined
}

export function expandHomePrefix(path: string, home: string): string {
  if (!HOME_PREFIX_RE.test(path)) return path
  const rest = path.slice(1)
  if (!rest) return home
  return `${home.replace(/[/\\]+$/, '')}${rest}`
}

export function resolvePathRef(
  path: string,
  relativeBase: string | undefined,
  home: string | undefined
): string | null {
  if (HOME_PREFIX_RE.test(path)) {
    return home ? expandHomePrefix(path, home) : path
  }
  // Absolute, or a non-current-user `~name/…` — don't glue onto the project.
  if (ABSOLUTE_PATH_RE.test(path) || path.startsWith('~')) return path
  if (!relativeBase) return null
  return `${relativeBase.replace(/[/\\]+$/, '')}/${path}`
}

function normalizeSlashes(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+/g, '/')
}

function normalizePath(path: string): string {
  const replaced = normalizeSlashes(path)
  const absolute = replaced.startsWith('/')
  const drive = replaced.match(/^([A-Za-z]:)\//)
  const parts: string[] = []

  for (const rawPart of replaced.split('/')) {
    if (!rawPart || rawPart === '.') continue
    if (rawPart === '..') {
      if (parts.length === 0) return absolute ? '/' : '..'
      parts.pop()
      continue
    }
    parts.push(rawPart)
  }

  if (drive) {
    return `${drive[1]}/${parts.slice(1).join('/')}`
  }
  return `${absolute ? '/' : ''}${parts.join('/')}` || (absolute ? '/' : '.')
}

export function isUnderDirectory(
  path: string,
  directory: string | undefined
): boolean {
  if (!directory) return false
  const normalizedPath = normalizePath(path)
  const normalizedDirectory = normalizePath(directory).replace(/\/$/, '')
  return (
    normalizedPath === normalizedDirectory ||
    normalizedPath.startsWith(`${normalizedDirectory}/`)
  )
}

export function isProjectScoped(
  resolved: string,
  roots: (string | undefined)[]
): boolean {
  return roots.some(root => isUnderDirectory(resolved, root))
}

export function decidePathRefOpen({
  text,
  projectPath,
  worktreePath,
  home,
}: {
  text: string
  projectPath?: string
  worktreePath?: string
  home?: string
}): PathRefOpenAction | null {
  const parsed = parsePathRef(text)
  if (!parsed) return null

  const resolvedHome = home ?? inferHomeDir(projectPath, worktreePath)
  const relativeBase = projectPath || worktreePath
  const resolved = resolvePathRef(parsed.path, relativeBase, resolvedHome)
  if (!resolved) return null

  if (parsed.kind === 'folder') {
    return { type: 'finder', path: resolved, reveal: false }
  }

  // Relative files resolve onto the project/worktree, so they stay in the
  // editor. Home/absolute files only go there when they actually live inside
  // one of those trees — otherwise reveal the file in Finder.
  if (isProjectScoped(resolved, [projectPath, worktreePath])) {
    return { type: 'editor', path: resolved, line: parsed.line }
  }
  return { type: 'finder', path: resolved, reveal: true }
}

export function decidePathRefDiff({
  text,
  worktreePath,
  home,
}: {
  text: string
  worktreePath?: string
  home?: string
}): PathRefDiffAction | null {
  const parsed = parsePathRef(text)
  if (!parsed || parsed.kind !== 'file' || !worktreePath) return null

  const resolvedHome = home ?? inferHomeDir(worktreePath)
  const resolved = resolvePathRef(parsed.path, worktreePath, resolvedHome)
  if (!resolved || !isUnderDirectory(resolved, worktreePath)) return null
  return { type: 'diff', path: resolved, worktreePath }
}

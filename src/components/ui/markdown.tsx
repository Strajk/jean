import {
  memo,
  useState,
  useCallback,
  useRef,
  useMemo,
  useContext,
  createContext,
  Children,
  cloneElement,
  isValidElement,
  type ReactNode,
  type ReactElement,
} from 'react'
import type { Components } from 'react-markdown'
import ReactMarkdown from 'react-markdown'
import rehypeRaw from 'rehype-raw'
import remarkGfm from 'remark-gfm'
import remend from 'remend'
import { remarkFixInterruptedLists } from '@/lib/remark-fix-interrupted-lists'
import { Copy, Check, Table, ListChecks } from 'lucide-react'
import { toast } from 'sonner'
import { copyToClipboard } from '@/lib/clipboard'
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from '@/components/ui/tooltip'
import { Checkbox } from '@/components/ui/checkbox'
import { MermaidBlock } from '@/components/ui/MermaidBlock'
import { cn } from '@/lib/utils'
import { getModifierSymbol } from '@/lib/platform'
import { useChatStore } from '@/store/chat-store'
import { useUIStore } from '@/store/ui-store'
import { useProjectsStore } from '@/store/projects-store'
import { queryClient } from '@/lib/query-client'
import { projectsQueryKeys } from '@/services/projects'
import { preferencesQueryKeys } from '@/services/preferences'
import type { Project } from '@/types/projects'
import type { AppPreferences } from '@/types/preferences'
import { convertFileSrc, invoke } from '@/lib/transport'

// Match a file-looking path, optionally followed by `:line` or `:line-line`.
// The path must contain a separator AND a file extension, so we don't try to
// open everyday inline code (`useState`, `console.log`) as a file. Range form
// trims to the start line.
const FILE_LINE_RE =
  /^([^\s:]+[/\\][^\s:]*?\.[A-Za-z0-9]+)(?::(\d+)(?:-\d+)?)?$/
const ABSOLUTE_PATH_RE = /^(\/|[a-zA-Z]:[\\/])/
// Current-user home only (`~`, `~/…`, `~\…`). `~other/…` is left alone so we
// don't invent another user's home, but it is still treated as non-relative.
const HOME_PREFIX_RE = /^~(?=$|[/\\])/

function envHomeDir(): string | undefined {
  if (typeof process === 'undefined') return undefined
  return process.env.HOME || process.env.USERPROFILE
}

function expandHomePrefix(path: string, home: string): string {
  if (!HOME_PREFIX_RE.test(path)) return path
  const rest = path.slice(1)
  if (!rest) return home
  return `${home.replace(/[/\\]+$/, '')}${rest}`
}

function resolveFileRefPath(
  path: string,
  relativeBase: string | undefined
): string | null {
  if (HOME_PREFIX_RE.test(path)) {
    const home = envHomeDir()
    return home ? expandHomePrefix(path, home) : path
  }
  // Absolute, or a non-current-user `~name/…` — don't glue onto the project.
  if (ABSOLUTE_PATH_RE.test(path) || path.startsWith('~')) return path
  if (!relativeBase) return null
  return `${relativeBase.replace(/[/\\]+$/, '')}/${path}`
}

// Strip wrapping backticks/quotes/parens that often arrive from copy-paste or
// rendered inline code that includes the markers in textContent.
function stripWrappers(input: string): string {
  let s = input.trim()
  // Repeatedly strip matching outer wrappers
  for (let i = 0; i < 4; i++) {
    const first = s[0]
    const last = s[s.length - 1]
    if (!first || !last) break
    if (
      (first === '`' && last === '`') ||
      (first === '"' && last === '"') ||
      (first === "'" && last === "'") ||
      (first === '(' && last === ')') ||
      (first === '[' && last === ']')
    ) {
      s = s.slice(1, -1).trim()
    } else {
      break
    }
  }
  return s
}

function tryOpenFileRef(text: string): boolean {
  const trimmed = stripWrappers(text)
  console.log('[file-ref] click', { text, trimmed })
  const match = trimmed.match(FILE_LINE_RE)
  if (!match) {
    console.log('[file-ref] no regex match', { trimmed, regex: FILE_LINE_RE })
    return false
  }
  const path = match[1] ?? ''
  if (!path) return false
  const lineStr = match[2] // may be undefined when no line number was given
  const line = lineStr ? Number.parseInt(lineStr, 10) : undefined
  console.log('[file-ref] matched', { path, line })
  const projectId = useProjectsStore.getState().selectedProjectId
  const projects = queryClient.getQueryData<Project[]>(
    projectsQueryKeys.list()
  )
  const project = projects?.find(p => p.id === projectId)
  let basePath = project?.path
  // Fallback to worktree path if no project path is available.
  if (!basePath) {
    const chat = useChatStore.getState()
    const wid = chat.activeWorktreeId
    basePath = wid ? chat.getWorktreePath(wid) : undefined
  }
  console.log('[file-ref] resolving relative', {
    path,
    projectId,
    projectPath: project?.path,
    basePath,
  })
  const resolved = resolveFileRefPath(path, basePath)
  if (!resolved) {
    console.warn('[file-ref] no base path; aborting')
    return false
  }
  // Reuse the existing editor preference / spawning logic from open_file_in_default_app
  // so this behaves the same as the "Open in Editor" button in FileContentModal,
  // gaining line-jump support across editors (Cursor/VS Code/Zed/IntelliJ/Xcode).
  const prefs = queryClient.getQueryData<AppPreferences>(
    preferencesQueryKeys.preferences()
  )
  const editor = prefs?.editor
  console.log('[file-ref] opening', { path: resolved, editor, line })
  invoke('open_file_in_default_app', { path: resolved, editor, line })
    .then(() => console.log('[file-ref] open_file_in_default_app resolved'))
    .catch(err =>
      console.error('[file-ref] open_file_in_default_app failed', err)
    )
  return true
}

// Option/Alt+click variant: open the file's git diff in the global FileDiffModal
// instead of the editor. Unlike opening in an editor (which resolves against the
// canonical project path), a diff must resolve against the *worktree* — that's
// the working tree carrying the uncommitted changes, and FileDiffModal matches
// the file by stripping the worktree prefix.
function tryOpenFileDiff(text: string): boolean {
  const trimmed = stripWrappers(text)
  const match = trimmed.match(FILE_LINE_RE)
  if (!match) return false
  const path = match[1] ?? ''
  if (!path) return false
  const chat = useChatStore.getState()
  const wid = chat.activeWorktreeId
  const worktreePath = wid ? chat.getWorktreePath(wid) : undefined
  if (!worktreePath) return false
  const abs = resolveFileRefPath(path, worktreePath)
  if (!abs) return false
  useUIStore.getState().openFileDiff(abs, worktreePath)
  return true
}

// A single file-looking token inside a fenced code block, rendered as a link.
// Cmd/Ctrl+click opens it in the editor; Option/Alt+click opens its git diff.
// Plain clicks are left alone so selecting text inside a code block stays easy —
// without a modifier the link is too aggressive and hijacks selection (mirrors
// editor "follow link" behavior). The default text cursor is kept for the same
// reason; the dotted underline + title are the affordance.
function FileRefLink({ token }: { token: string }) {
  return (
    <span
      className="underline decoration-dotted underline-offset-2 hover:decoration-solid hover:text-foreground"
      title={`${getModifierSymbol()}+click to open · ⌥+click for diff`}
      onClick={e => {
        if (e.altKey) {
          tryOpenFileDiff(token)
          return
        }
        if (!e.metaKey && !e.ctrlKey) return
        tryOpenFileRef(token)
      }}
    >
      {token}
    </span>
  )
}

// Scan fenced code block text and wrap file-shaped tokens (path with a
// separator + extension, optional `:line`) in clickable links. Splitting on
// whitespace with a capturing group preserves every space/newline verbatim, so
// the rendered block and the copy button text stay byte-identical to the source.
function linkifyFileRefs(text: string): ReactNode {
  const parts = text.split(/(\s+)/)
  let key = 0
  return parts.map(part => {
    if (!part || /\s/.test(part)) return part
    const stripped = stripWrappers(part)
    if (FILE_LINE_RE.test(stripped)) {
      return <FileRefLink key={key++} token={part} />
    }
    return part
  })
}

// Memoize the (potentially large) tokenization per code block so streaming
// re-renders of a message don't re-scan unchanged blocks.
function CodeBlockContent({
  text,
  className,
}: {
  text: string
  className?: string
}) {
  const content = useMemo(() => linkifyFileRefs(text), [text])
  return <code className={className}>{content}</code>
}

interface MarkdownProps {
  children: string
  /**
   * Enable streaming mode: auto-closes incomplete markdown and skips the
   * expensive rehype-raw HTML pass (raw HTML shows as literal text until the
   * completed message re-renders without `streaming`).
   */
  streaming?: boolean
  className?: string
  /** Rendering context (tool-call keeps the same ordered-list gutter as chat). */
  variant?: 'chat' | 'tool-call'
  /** Chat message ID — enables per-table checklist persistence when set */
  messageId?: string
  /** Owning session ID — required alongside messageId for checklist persistence */
  sessionId?: string
  /** Smaller mobile heading + spacing for narrow modal contexts */
  compact?: boolean
}

interface MarkdownTableContextValue {
  messageId: string | null
  sessionId: string | null
}

const MarkdownTableContext = createContext<MarkdownTableContextValue>({
  messageId: null,
  sessionId: null,
})

interface ChecklistInjectionContextValue {
  checkedRows: Set<number> | null
  onToggle: (rowIndex: number) => void
}

const ChecklistInjectionContext = createContext<ChecklistInjectionContextValue>(
  {
    checkedRows: null,
    onToggle: () => undefined,
  }
)

function extractText(node: ReactNode): string {
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(extractText).join('')
  if (node && typeof node === 'object' && 'props' in node) {
    return extractText(
      (node as { props: { children?: ReactNode } }).props.children
    )
  }
  return ''
}

function openLocalFileLink(href: string | undefined): boolean {
  if (!href || href.startsWith('#') || /^[a-z][a-z\d+.-]*:/i.test(href)) {
    return false
  }

  const decodedHref = decodeURIComponent(href)
  const isAbsolute =
    decodedHref.startsWith('/') || /^[a-z]:[\\/]/i.test(decodedHref)
  const rootPath = useChatStore.getState().activeWorktreePath
  if (!isAbsolute && !rootPath) return false

  const separator = rootPath?.includes('\\') ? '\\' : '/'
  const path = isAbsolute
    ? decodedHref
    : `${rootPath?.replace(/[\\/]+$/, '')}${separator}${decodedHref.replace(/^[\\/]+/, '')}`
  useUIStore.getState().setViewingFilePath(path)
  return true
}

// A ```mermaid fence is rendered as a diagram instead of a code block. The
// language lives on the <code> child that react-markdown nests inside <pre>, so
// the swap has to happen at the <pre> level — otherwise the diagram would end up
// wrapped in the code block's monospace/copy-button chrome.
function findMermaidSource(children: ReactNode): string | null {
  for (const child of Children.toArray(children)) {
    if (!isValidElement(child)) continue
    const props = child.props as { className?: string; children?: ReactNode }
    if (!props.className?.split(/\s+/).includes('language-mermaid')) continue
    // Fenced code always carries a trailing newline; drop it so the copied
    // source matches what the model wrote.
    return extractText(props.children).replace(/\n$/, '')
  }
  return null
}

function CodeBlock({ children }: { children: ReactNode }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = useCallback(() => {
    const text = extractText(children)
    copyToClipboard(text)
    toast.success('Copied to clipboard')
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }, [children])

  return (
    <div className="relative my-5 min-w-0 max-w-full">
      <pre className="max-w-full overflow-x-auto rounded-lg bg-muted p-4 pr-10 text-sm">
        {children}
      </pre>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy code"
            className="absolute right-2 top-2 opacity-50 hover:opacity-100 transition-opacity p-1.5 rounded-md hover:bg-background/80 text-muted-foreground hover:text-foreground cursor-pointer"
          >
            {copied ? (
              <Check className="size-4" />
            ) : (
              <Copy className="size-4" />
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent>Copy code</TooltipContent>
      </Tooltip>
    </div>
  )
}

function extractTableData(table: HTMLTableElement): string[][] {
  return Array.from(table.querySelectorAll('tr')).map(row =>
    Array.from(row.querySelectorAll('th, td')).flatMap(cell =>
      (cell as HTMLElement).dataset.checklistCell
        ? []
        : [(cell.textContent ?? '').trim()]
    )
  )
}

function tableToTsv(data: string[][]): string {
  return data.map(row => row.join('\t')).join('\n')
}

function tableToMarkdown(data: string[][]): string {
  if (data.length === 0) return ''
  const [header, ...rows] = data
  if (!header) return ''
  const headerLine = `| ${header.join(' | ')} |`
  const separator = `| ${header.map(() => '---').join(' | ')} |`
  const bodyLines = rows.map(row => `| ${row.join(' | ')} |`)
  return [headerLine, separator, ...bodyLines].join('\n')
}

function markdownImageSrc(src: string | undefined): string | undefined {
  if (!src) return src
  if (/^(https?:|data:|blob:|asset:|\/api\/|#)/i.test(src)) return src
  return convertFileSrc(src)
}

/**
 * Prepend a leading checkbox cell into a row by cloning the tr element and
 * injecting the new cell before the original children. `leading` must be a
 * cell element (th/td) carrying data-checklist-cell so extraction ignores it
 * for markdown / TSV copy.
 */
function cloneRowWithLeadingCell(
  row: ReactNode,
  leading: ReactNode
): ReactNode {
  if (!isValidElement(row)) return row
  const rowEl = row as ReactElement<{ children?: ReactNode }>
  const original = rowEl.props.children
  return cloneElement(rowEl, {}, [leading, original])
}

const CHECKLIST_THEAD_LEADING = (
  <th
    key="__checklist__"
    data-checklist-cell="true"
    className="w-10 px-2"
    aria-hidden
  />
)

function ChecklistAwareThead({ children }: { children?: ReactNode }) {
  const { checkedRows } = useContext(ChecklistInjectionContext)
  if (!checkedRows) {
    return <thead className="bg-muted/50">{children}</thead>
  }
  const augmented = Children.map(children, row =>
    cloneRowWithLeadingCell(row, CHECKLIST_THEAD_LEADING)
  )
  return <thead className="bg-muted/50">{augmented}</thead>
}

function ChecklistAwareTbody({ children }: { children?: ReactNode }) {
  const { checkedRows, onToggle } = useContext(ChecklistInjectionContext)
  if (!checkedRows) {
    return <tbody>{children}</tbody>
  }
  let rowIdx = 0
  const augmented = Children.map(children, row => {
    if (!isValidElement(row)) return row
    const idx = rowIdx++
    const isChecked = checkedRows.has(idx)
    const leading = (
      <td
        key="__checklist__"
        data-checklist-cell="true"
        className="w-10 px-2 align-middle"
      >
        <Checkbox
          checked={isChecked}
          onCheckedChange={() => onToggle(idx)}
          aria-label={`Toggle row ${idx + 1}`}
          className="cursor-pointer"
        />
      </td>
    )
    return cloneRowWithLeadingCell(row, leading)
  })
  return <tbody>{augmented}</tbody>
}

interface TableBlockProps {
  children: ReactNode
  tableOffset: number
}

function TableBlock({ children, tableOffset }: TableBlockProps) {
  const tableRef = useRef<HTMLTableElement>(null)
  const [copiedFormat, setCopiedFormat] = useState<'markdown' | 'tsv' | null>(
    null
  )

  const { messageId, sessionId: ctxSessionId } =
    useContext(MarkdownTableContext)
  const tableKey = messageId ? `${messageId}:${tableOffset}` : null

  const storeSessionId = useChatStore(state => {
    if (state.activeWorktreeId) {
      return state.activeSessionIds[state.activeWorktreeId] ?? null
    }
    return null
  })
  const sessionId = ctxSessionId ?? storeSessionId
  const checkedRows = useChatStore(state =>
    sessionId && tableKey
      ? (state.tableCheckedRows[sessionId]?.[tableKey] ?? null)
      : null
  )
  const checklistEnabled = checkedRows !== null
  const canUseChecklist = Boolean(sessionId && tableKey)

  const handleCopy = useCallback((format: 'markdown' | 'tsv') => {
    if (!tableRef.current) return
    const data = extractTableData(tableRef.current)
    const text =
      format === 'markdown' ? tableToMarkdown(data) : tableToTsv(data)
    copyToClipboard(text)
    toast.success(
      format === 'markdown' ? 'Copied as Markdown' : 'Copied for spreadsheet'
    )
    setCopiedFormat(format)
    setTimeout(() => setCopiedFormat(null), 2000)
  }, [])

  const handleToggleChecklist = useCallback(() => {
    if (!sessionId || !tableKey) return
    const store = useChatStore.getState()
    if (store.tableCheckedRows[sessionId]?.[tableKey]) {
      store.disableTableChecklist(sessionId, tableKey)
    } else {
      store.enableTableChecklist(sessionId, tableKey)
    }
  }, [sessionId, tableKey])

  const handleToggleRow = useCallback(
    (rowIndex: number) => {
      if (!sessionId || !tableKey) return
      useChatStore
        .getState()
        .toggleTableRowChecked(sessionId, tableKey, rowIndex)
    },
    [sessionId, tableKey]
  )

  const checklistCtxValue = useMemo(
    () => ({ checkedRows, onToggle: handleToggleRow }),
    [checkedRows, handleToggleRow]
  )

  const btnClass =
    'opacity-50 hover:opacity-100 transition-opacity p-1.5 rounded-md hover:bg-background/80 text-muted-foreground hover:text-foreground cursor-pointer'
  const activeBtnClass =
    'opacity-100 transition-opacity p-1.5 rounded-md bg-background/80 text-foreground cursor-pointer'

  return (
    <div className="my-5">
      <div className="mb-2 flex justify-end gap-0.5">
        {canUseChecklist && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={handleToggleChecklist}
                className={checklistEnabled ? activeBtnClass : btnClass}
                aria-label={
                  checklistEnabled ? 'Turn off checklist' : 'Toggle checklist'
                }
                aria-pressed={checklistEnabled}
              >
                <ListChecks className="size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent>
              {checklistEnabled ? 'Turn off checklist' : 'Toggle checklist'}
            </TooltipContent>
          </Tooltip>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => handleCopy('markdown')}
              aria-label="Copy as Markdown"
              className={btnClass}
            >
              {copiedFormat === 'markdown' ? (
                <Check className="size-4" />
              ) : (
                <Table className="size-4" />
              )}
            </button>
          </TooltipTrigger>
          <TooltipContent>Copy as Markdown</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => handleCopy('tsv')}
              aria-label="Copy for spreadsheet"
              className={btnClass}
            >
              {copiedFormat === 'tsv' ? (
                <Check className="size-4" />
              ) : (
                <Copy className="size-4" />
              )}
            </button>
          </TooltipTrigger>
          <TooltipContent>Copy for spreadsheet</TooltipContent>
        </Tooltip>
      </div>
      <div className="overflow-x-auto">
        <ChecklistInjectionContext.Provider value={checklistCtxValue}>
          <table ref={tableRef} className="min-w-full border-collapse text-sm">
            {children}
          </table>
        </ChecklistInjectionContext.Provider>
      </div>
    </div>
  )
}

const components: Components = {
  // Headers - clear hierarchy with generous spacing
  h1: ({ children }) => (
    <div className="mt-6 mb-4 text-xl sm:text-3xl sm:mt-8 sm:mb-5 font-bold text-foreground first:mt-0">
      {children}
    </div>
  ),
  h2: ({ children }) => (
    <div className="mt-6 mb-3 text-lg sm:text-2xl sm:mt-8 sm:mb-4 font-bold text-foreground first:mt-0">
      {children}
    </div>
  ),
  h3: ({ children }) => (
    <div className="mt-5 mb-2 text-base sm:text-xl sm:mt-7 sm:mb-3 font-semibold text-foreground first:mt-0">
      {children}
    </div>
  ),
  h4: ({ children }) => (
    <div className="mt-4 mb-2 text-sm sm:text-lg sm:mt-6 sm:mb-2.5 font-semibold text-foreground first:mt-0">
      {children}
    </div>
  ),
  h5: ({ children }) => (
    <div className="mt-4 mb-1.5 text-sm sm:text-base sm:mt-5 sm:mb-2 font-medium text-foreground first:mt-0">
      {children}
    </div>
  ),
  h6: ({ children }) => (
    <div className="mt-3 mb-1 text-xs sm:text-sm sm:mt-4 sm:mb-1.5 font-medium text-muted-foreground first:mt-0">
      {children}
    </div>
  ),

  // Emphasis
  strong: ({ children }) => (
    <strong className="font-semibold">{children}</strong>
  ),
  em: ({ children }) => <em className="italic">{children}</em>,

  // Code - inline and blocks
  code: ({ children, className }) => {
    // Fenced code blocks have a className like "language-js". A fence without a
    // language hint has no such className, so we also treat any multi-line code
    // as a block — inline code is always single-line, so this never misclassifies
    // it. Inside blocks, file-looking tokens become clickable links (same path
    // resolution / editor machinery as inline refs).
    const text = extractText(children)
    const isBlock = className?.startsWith('language-') || text.includes('\n')
    if (isBlock) {
      return <CodeBlockContent text={text} className={className} />
    }
    // Inline code. Click checks for a `path:line[-line]` ref and opens it in
    // the editor; Option/Alt+click opens its git diff instead. Matching happens
    // on click only because chats can contain a lot of inline code that almost
    // never matches and we don't want per-render parsing.
    return (
      <code
        className="rounded-md bg-muted px-1.5 py-0.5 text-[0.875em] cursor-pointer hover:bg-muted/70"
        onClick={e => {
          const text = e.currentTarget.textContent ?? ''
          if (e.altKey) {
            tryOpenFileDiff(text)
            return
          }
          tryOpenFileRef(text)
        }}
      >
        {children}
      </code>
    )
  },

  // Code blocks
  pre: ({ children }) => {
    const mermaidSource = findMermaidSource(children)
    if (mermaidSource !== null) {
      return <MermaidBlock source={mermaidSource} />
    }
    return <CodeBlock>{children}</CodeBlock>
  },

  // Images
  img: ({ src, alt }) => (
    <img
      src={markdownImageSrc(src)}
      alt={alt || ''}
      className="max-w-full h-auto rounded-md my-4"
    />
  ),

  // Links
  a: ({ href, children }) => (
    <a
      href={href}
      onClick={event => {
        if (openLocalFileLink(href)) event.preventDefault()
      }}
      className="underline underline-offset-2 hover:text-foreground"
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  ),

  // Lists - generous spacing and indentation
  ul: ({ children, className, ...props }) => (
    <ul
      {...props}
      className={cn('my-4 pl-6 list-disc list-outside space-y-2', className)}
    >
      {children}
    </ul>
  ),
  // pl-8 (not pl-6): double-digit markers ("10.") need extra gutter width when
  // list-outside paints into padding; chat parents use overflow-x-hidden and
  // otherwise clip the tens digit to ".0", ".1" (issue #542). tool-call keeps
  // the same width for consistency.
  ol: ({ children, className, ...props }) => (
    <ol
      {...props}
      className={cn('my-4 pl-8 list-decimal list-outside space-y-2', className)}
    >
      {children}
    </ol>
  ),
  li: ({ children, className, ...props }) => (
    <li {...props} className={cn('leading-relaxed', className)}>
      {children}
    </li>
  ),

  // Blockquotes - more prominent
  blockquote: ({ children }) => (
    <blockquote className="my-5 border-l-2 border-muted-foreground/40 pl-4 py-1 italic">
      {children}
    </blockquote>
  ),

  // Paragraphs - more breathing room. whitespace-pre-wrap keeps single spaces
  // visible if a stream left odd mid-token spacing; ligatures off avoids fonts
  // visually merging fragments (Grok ACP emits many tiny word pieces).
  p: ({ children }) => (
    <p className="my-3 leading-relaxed first:mt-0 last:mb-0 whitespace-pre-wrap [font-variant-ligatures:none]">
      {children}
    </p>
  ),

  // Task list checkboxes (from remark-gfm) → shadcn Checkbox for theme-aware styling
  input: ({ type, checked, ...props }) => {
    if (type === 'checkbox') {
      return (
        <Checkbox
          checked={!!checked}
          tabIndex={-1}
          aria-readonly
          className="mt-0.5 pointer-events-none"
        />
      )
    }
    return <input type={type} checked={checked} {...props} />
  },

  // Tables
  table: ({ children, node }) => {
    const offset = node?.position?.start?.offset ?? 0
    return <TableBlock tableOffset={offset}>{children}</TableBlock>
  },
  thead: ({ children }) => (
    <ChecklistAwareThead>{children}</ChecklistAwareThead>
  ),
  tbody: ({ children }) => (
    <ChecklistAwareTbody>{children}</ChecklistAwareTbody>
  ),
  tr: ({ children }) => <tr className="border-b border-border">{children}</tr>,
  th: ({ children }) => (
    <th className="px-4 py-2.5 text-left font-semibold">{children}</th>
  ),
  td: ({ children }) => <td className="px-4 py-2.5">{children}</td>,
}

// Mermaid diagrams stay as plain source while streaming. remend auto-closes the
// unterminated fence for display, so a half-emitted diagram parses as complete
// on every frame — rendering it would flicker between partial pictures and parse
// errors, and pay for a full layout per token. The completed message re-renders
// without `streaming` and the diagram appears then.
const streamingPre: Components['pre'] = ({ children }) => (
  <CodeBlock>{children}</CodeBlock>
)

const streamingComponents: Components = {
  ...components,
  // whitespace-pre-wrap keeps mid-stream spaces visible under rapid reparse
  // (Grok emits many tiny word fragments per frame). Ligatures off avoids
  // fonts collapsing adjacent tokens visually while text is still settling.
  p: ({ children }) => (
    <p className="my-0 leading-relaxed first:mt-0 last:mb-0 whitespace-pre-wrap [font-variant-ligatures:none]">
      {children}
    </p>
  ),
  pre: streamingPre,
}

const toolCallComponents: Components = {
  ...components,
  ol: ({ children, className, ...props }) => (
    <ol
      {...props}
      className={cn('my-4 pl-8 list-decimal list-outside space-y-2', className)}
    >
      {children}
    </ol>
  ),
}

const toolCallStreamingComponents: Components = {
  ...toolCallComponents,
  p: ({ children }) => (
    <p className="my-0 leading-relaxed first:mt-0 last:mb-0 whitespace-pre-wrap [font-variant-ligatures:none]">
      {children}
    </p>
  ),
  pre: streamingPre,
}

const compactComponents: Components = {
  ...components,
  h1: ({ children }) => (
    <div className="mt-6 mb-4 text-base md:text-3xl md:mt-8 md:mb-5 font-bold text-foreground first:mt-0">
      {children}
    </div>
  ),
  h2: ({ children }) => (
    <div className="mt-6 mb-3 text-sm md:text-2xl md:mt-8 md:mb-4 font-bold text-foreground first:mt-0">
      {children}
    </div>
  ),
  h3: ({ children }) => (
    <div className="mt-5 mb-2 text-sm md:text-xl md:mt-7 md:mb-3 font-semibold text-foreground first:mt-0">
      {children}
    </div>
  ),
  h4: ({ children }) => (
    <div className="mt-4 mb-2 text-xs md:text-lg md:mt-6 md:mb-2.5 font-semibold text-foreground first:mt-0">
      {children}
    </div>
  ),
  h5: ({ children }) => (
    <div className="mt-4 mb-1.5 text-xs md:text-base md:mt-5 md:mb-2 font-medium text-foreground first:mt-0">
      {children}
    </div>
  ),
  h6: ({ children }) => (
    <div className="mt-3 mb-1 text-xs md:text-sm md:mt-4 md:mb-1.5 font-medium text-muted-foreground first:mt-0">
      {children}
    </div>
  ),
}

// Module-level plugin arrays keep references stable across renders.
// remarkFixInterruptedLists runs after GFM so task lists are already parsed,
// then nests orphan sibling ULs under the preceding OL item (issue #200).
const remarkPlugins = [remarkGfm, remarkFixInterruptedLists]
// rehype-raw re-parses the full accumulated text as HTML on every render —
// the dominant per-frame cost while streaming — so streaming mode skips it
// and only completed (non-streaming) renders apply it.
const rehypePlugins = [rehypeRaw]

/**
 * Memoized markdown renderer to prevent expensive re-parsing
 * ReactMarkdown is expensive, so we avoid re-renders when content hasn't changed
 */
const Markdown = memo(function Markdown({
  children,
  streaming = false,
  className,
  variant = 'chat',
  messageId,
  sessionId,
  compact = false,
}: MarkdownProps) {
  // Apply remend preprocessing for streaming content to auto-close incomplete
  // markdown. remend strips a single trailing space (incomplete-markdown
  // heuristic) — restore it so space-bearing stream tails don't disappear
  // mid-token when the next delta is delayed.
  const content = streaming
    ? (() => {
        const hadTrailingSpace =
          children.endsWith(' ') && !children.endsWith('  ')
        const repaired = remend(children)
        return hadTrailingSpace && !repaired.endsWith(' ')
          ? `${repaired} `
          : repaired
      })()
    : children

  const contextValue = useMemo(
    () => ({ messageId: messageId ?? null, sessionId: sessionId ?? null }),
    [messageId, sessionId]
  )

  const componentsToUse = streaming
    ? variant === 'tool-call'
      ? toolCallStreamingComponents
      : streamingComponents
    : compact
      ? compactComponents
      : variant === 'tool-call'
        ? toolCallComponents
        : components

  return (
    <div className={cn('markdown leading-relaxed break-words', className)}>
      <MarkdownTableContext.Provider value={contextValue}>
        <ReactMarkdown
          components={componentsToUse}
          remarkPlugins={remarkPlugins}
          rehypePlugins={streaming ? undefined : rehypePlugins}
        >
          {content}
        </ReactMarkdown>
      </MarkdownTableContext.Provider>
    </div>
  )
})

export { Markdown }

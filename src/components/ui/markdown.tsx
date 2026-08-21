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
import { remarkSoftBreaks } from '@/lib/remark-soft-breaks'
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
import { openExternal } from '@/lib/platform'
import {
  decidePathRefDiff,
  decidePathRefOpen,
  parseHttpUrl,
  parsePathRef,
} from '@/lib/file-refs'

function activePathRoots(): {
  projectPath?: string
  worktreePath?: string
} {
  const projectId = useProjectsStore.getState().selectedProjectId
  const projects = queryClient.getQueryData<Project[]>(projectsQueryKeys.list())
  const project = projects?.find(p => p.id === projectId)
  const chat = useChatStore.getState()
  const wid = chat.activeWorktreeId
  const worktreePath = wid ? chat.getWorktreePath(wid) : undefined
  return { projectPath: project?.path || worktreePath, worktreePath }
}

function tryOpenUrlRef(text: string): boolean {
  const href = parseHttpUrl(text)
  if (!href) return false
  void openExternal(href).catch(err =>
    console.error('[file-ref] openExternal failed', err)
  )
  return true
}

function tryOpenFileRef(text: string): boolean {
  if (tryOpenUrlRef(text)) return true
  const { projectPath, worktreePath } = activePathRoots()
  const action = decidePathRefOpen({ text, projectPath, worktreePath })
  if (!action) return false

  if (action.type === 'finder') {
    invoke('open_worktree_in_finder', {
      worktreePath: action.path,
      reveal: action.reveal,
    }).catch(err =>
      console.error('[file-ref] open_worktree_in_finder failed', err)
    )
    return true
  }

  // Reuse the existing editor-spawn machinery so this matches "Open in Editor"
  // (Cursor/VS Code/Zed/IntelliJ/Xcode line-jump included).
  const prefs = queryClient.getQueryData<AppPreferences>(
    preferencesQueryKeys.preferences()
  )
  invoke('open_file_in_default_app', {
    path: action.path,
    editor: prefs?.editor,
    line: action.line,
  }).catch(err =>
    console.error('[file-ref] open_file_in_default_app failed', err)
  )
  return true
}

// Option/Alt+click: uncommitted git diff, but only when the file actually
// lives in the worktree. Off-project home/absolute files have no useful diff.
function tryOpenFileDiff(text: string): boolean {
  const { worktreePath } = activePathRoots()
  const action = decidePathRefDiff({ text, worktreePath })
  if (!action) return false
  useUIStore.getState().openFileDiff(action.path, action.worktreePath)
  return true
}

function pathRefTitle(token: string): string {
  const mod = getModifierSymbol()
  if (parseHttpUrl(token)) return `${mod}+click to open`
  const parsed = parsePathRef(token)
  if (parsed?.kind === 'folder') {
    return `${mod}+click to open in Finder`
  }
  return `${mod}+click to open · ⌥+click for diff`
}

// A single file-looking token inside a fenced code block, rendered as a link.
// Cmd/Ctrl+click opens it (editor or Finder); Option/Alt+click opens its git
// diff when the file is in the worktree. Plain clicks stay selection.
function FileRefLink({ token }: { token: string }) {
  return (
    <span
      className="underline decoration-dotted underline-offset-2 hover:decoration-solid hover:text-foreground"
      title={pathRefTitle(token)}
      onClick={e => {
        if (e.altKey) {
          if (!tryOpenFileDiff(token)) tryOpenFileRef(token)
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

// Scan fenced code block text and wrap path refs (files, trailing-slash
// folders, extensionless home/absolute folders) as links. Splitting on
// whitespace with a capturing group preserves every space/newline verbatim.
function linkifyFileRefs(text: string): ReactNode {
  const parts = text.split(/(\s+)/)
  let key = 0
  return parts.map(part => {
    if (!part || /\s/.test(part)) return part
    if (parseHttpUrl(part) || parsePathRef(part)) {
      return <FileRefLink key={key++} token={part} />
    }
    return part
  })
}

// Memoize the (potentially large) tokenization per code block so streaming
// re-renders of a message don't re-scan unchanged blocks.
function InlineCode({
  children,
  subtle = false,
}: {
  children: ReactNode
  /** User bubbles: tint from the bubble text so invert stays readable. */
  subtle?: boolean
}) {
  const readonly = useContext(MarkdownReadonlyContext)
  return (
    <code
      className={cn(
        subtle
          ? 'rounded px-1 py-px font-mono text-[0.9em] bg-current/10'
          : 'rounded-md bg-muted px-1.5 py-0.5 text-[0.875em]',
        !readonly &&
          (subtle
            ? 'cursor-pointer hover:bg-current/15'
            : 'cursor-pointer hover:bg-muted/70')
      )}
      onClick={
        readonly
          ? undefined
          : e => {
              const text = e.currentTarget.textContent ?? ''
              if (e.altKey) {
                if (tryOpenFileDiff(text)) return
              }
              tryOpenFileRef(text)
            }
      }
    >
      {children}
    </code>
  )
}

function CodeBlockContent({
  text,
  className,
}: {
  text: string
  className?: string
}) {
  const readonly = useContext(MarkdownReadonlyContext)
  const content = useMemo(
    () => (readonly ? text : linkifyFileRefs(text)),
    [readonly, text]
  )
  return <code className={className}>{content}</code>
}

const MarkdownReadonlyContext = createContext(false)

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
  variant?: 'chat' | 'tool-call' | 'user'
  /** Chat message ID — enables per-table checklist persistence when set */
  messageId?: string
  /** Owning session ID — required alongside messageId for checklist persistence */
  sessionId?: string
  /** Smaller mobile heading + spacing for narrow modal contexts */
  compact?: boolean
  /**
   * Treat leftover single newlines as hard breaks. User prompts used to
   * render with pre-wrap, so casual line breaks should still show.
   */
  breaks?: boolean
  /**
   * Public/read-only render: same markdown, but no Jean file-open / diff
   * clicks. Used by the shared transcript page.
   */
  readonly?: boolean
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
  const readonly = useContext(MarkdownReadonlyContext)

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
      {readonly ? null : (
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
      )}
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
    // it. Inside blocks, path-looking and http(s) tokens become clickable
    // links (same routing as inline refs).
    const text = extractText(children)
    const isBlock = className?.startsWith('language-') || text.includes('\n')
    if (isBlock) {
      return <CodeBlockContent text={text} className={className} />
    }
    // Inline code. Click checks for an http(s) URL or a path ref (editor for
    // project files, Finder for folders / off-project paths). Option/Alt+click
    // opens a git diff when the file is in the worktree. Matching happens on
    // click only because chats can contain a lot of inline code that almost
    // never matches and we don't want per-render parsing.
    return <InlineCode>{children}</InlineCode>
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

// User bubbles are narrow and may invert colors in light theme. Inherit the
// bubble text color (no text-foreground) so invert keeps working, and keep
// headings small so `# Title` does not explode the bubble.
const userComponents: Components = {
  ...components,
  h1: ({ children }) => (
    <div className="mt-3 mb-2 text-base font-bold first:mt-0">{children}</div>
  ),
  h2: ({ children }) => (
    <div className="mt-3 mb-1.5 text-sm font-semibold first:mt-0">
      {children}
    </div>
  ),
  h3: ({ children }) => (
    <div className="mt-2.5 mb-1 text-sm font-semibold first:mt-0">
      {children}
    </div>
  ),
  h4: ({ children }) => (
    <div className="mt-2 mb-1 text-sm font-medium first:mt-0">{children}</div>
  ),
  h5: ({ children }) => (
    <div className="mt-2 mb-0.5 text-sm font-medium first:mt-0">{children}</div>
  ),
  h6: ({ children }) => (
    <div className="mt-2 mb-0.5 text-xs font-medium first:mt-0 opacity-80">
      {children}
    </div>
  ),
  p: ({ children }) => (
    <p className="my-1.5 leading-relaxed first:mt-0 last:mb-0 whitespace-pre-wrap [font-variant-ligatures:none]">
      {children}
    </p>
  ),
  ul: ({ children, className, ...props }) => (
    <ul
      {...props}
      className={cn('my-2 pl-5 list-disc list-outside space-y-1', className)}
    >
      {children}
    </ul>
  ),
  ol: ({ children, className, ...props }) => (
    <ol
      {...props}
      className={cn('my-2 pl-6 list-decimal list-outside space-y-1', className)}
    >
      {children}
    </ol>
  ),
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-2 border-current/30 pl-3 py-0.5 italic">
      {children}
    </blockquote>
  ),
  a: ({ href, children }) => (
    <a
      href={href}
      className="underline underline-offset-2 hover:opacity-80"
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  ),
  // `bg-muted` chips wash out on inverted (dark) user bubbles. Tint from
  // currentColor so light and inverted bubbles stay readable.
  code: ({ children, className }) => {
    const text = extractText(children)
    const isBlock = className?.startsWith('language-') || text.includes('\n')
    if (isBlock) {
      return <CodeBlockContent text={text} className={className} />
    }
    return <InlineCode subtle>{children}</InlineCode>
  },
}

// Module-level plugin arrays keep references stable across renders.
// remarkFixInterruptedLists runs after GFM so task lists are already parsed,
// then nests orphan sibling ULs under the preceding OL item (issue #200).
const remarkPlugins = [remarkGfm, remarkFixInterruptedLists]
const remarkPluginsWithBreaks = [
  remarkGfm,
  remarkFixInterruptedLists,
  remarkSoftBreaks,
]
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
  readonly = false,
  breaks = false,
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
    : variant === 'user'
      ? userComponents
      : compact
        ? compactComponents
        : variant === 'tool-call'
          ? toolCallComponents
          : components

  return (
    <div className={cn('markdown leading-relaxed break-words', className)}>
      <MarkdownReadonlyContext.Provider value={readonly}>
        <MarkdownTableContext.Provider value={contextValue}>
          <ReactMarkdown
            components={componentsToUse}
            remarkPlugins={breaks ? remarkPluginsWithBreaks : remarkPlugins}
            rehypePlugins={streaming ? undefined : rehypePlugins}
          >
            {content}
          </ReactMarkdown>
        </MarkdownTableContext.Provider>
      </MarkdownReadonlyContext.Provider>
    </div>
  )
})

export { Markdown }

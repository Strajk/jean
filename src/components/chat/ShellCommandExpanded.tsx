import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  Drama,
  GitCommit,
  MonitorPlay,
  MousePointerClick,
  Trash2,
  Upload,
  type LucideIcon,
} from 'lucide-react'
import { stripAnsi } from '@/lib/strip-ansi'
import { formatShellCommand } from '@/lib/shell-format'
import {
  formatImportantShellTitle,
  type ImportantShellFlag,
} from '@/lib/shell-command-display'
import { useSyntaxHighlighting } from '@/hooks/useSyntaxHighlighting'
import { useTheme } from '@/hooks/use-theme'
import { usePreferences } from '@/services/preferences'
import type { SyntaxTheme } from '@/types/preferences'

/**
 * Resolve the user's configured syntax theme for the active light/dark mode
 * (mirrors FileContentModal). Shared by the collapsed and expanded shell views.
 */
function useResolvedSyntaxTheme(): SyntaxTheme {
  const { theme } = useTheme()
  const { data: preferences } = usePreferences()

  const resolvedTheme = useMemo((): 'dark' | 'light' => {
    if (theme === 'system') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
    }
    return theme
  }, [theme])

  return resolvedTheme === 'dark'
    ? (preferences?.syntax_theme_dark ?? 'vitesse-black')
    : (preferences?.syntax_theme_light ?? 'github-light')
}

interface ShellCommandExpandedProps {
  command?: string
  description?: string
}

/**
 * Expanded Bash tool view: pretty-prints the command with shfmt and renders it
 * with bash syntax highlighting.
 *
 * Two safe, progressive layers: formatting (`formatShellCommand`) restructures
 * top-level chains/pipelines but never touches embedded/quoted scripts;
 * highlighting then colorizes the result. Highlighting is the only readability
 * lever that helps *every* command (including ssh/`bash -c` blobs that can't be
 * safely reformatted), and it never changes a byte.
 *
 * Both layers are async and fail-safe: the raw command renders immediately, is
 * upgraded to the formatted version, then to the highlighted version — and on
 * any failure we fall back to plain monospace so the exact command always shows.
 */
export function ShellCommandExpanded({
  command,
  description,
}: ShellCommandExpandedProps) {
  const [formatted, setFormatted] = useState(command)

  useEffect(() => {
    if (!command) {
      setFormatted(command)
      return
    }
    let cancelled = false
    void formatShellCommand(command).then(result => {
      if (!cancelled) setFormatted(result)
    })
    return () => {
      cancelled = true
    }
  }, [command])

  const code = stripAnsi(formatted ?? command ?? '(no command)')

  return (
    <div className="min-w-0">
      {description && (
        <div className="mb-1.5 whitespace-pre-wrap text-muted-foreground/80">
          {description}
        </div>
      )}
      <HighlightedShell code={code} />
    </div>
  )
}

/**
 * Renders multi-line bash code with Shiki highlighting. Falls back to plain
 * monospace while the highlighter loads or if it errors.
 */
function HighlightedShell({ code }: { code: string }) {
  const syntaxTheme = useResolvedSyntaxTheme()
  const { html, error } = useSyntaxHighlighting(code, 'bash', syntaxTheme)

  if (error || !html) {
    return <pre className="whitespace-pre-wrap font-mono">{code}</pre>
  }

  // Strip Shiki's own background/padding so it blends into the tool row, and
  // wrap long lines (commands shouldn't force horizontal scroll).
  return (
    <div
      className="font-mono [&_code]:!bg-transparent [&_pre]:!m-0 [&_pre]:!bg-transparent [&_pre]:!p-0 [&_pre]:whitespace-pre-wrap [&_pre]:break-words"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

const IMPORTANT_SHELL_ICONS: Record<ImportantShellFlag, LucideIcon> = {
  commit: GitCommit,
  push: Upload,
  rm: Trash2,
  dev: MonitorPlay,
  playwriter: Drama,
  'agent-browser': MousePointerClick,
}

/**
 * Layout-neutral hint that a shell command contains important operations.
 * Tints the tool icon purple and parks one same-size icon per match to its
 * right, each half-overlapping the previous (absolute, so the row width does
 * not change). Commit, push, rm, dev, playwriter, and agent-browser each
 * get their own glyph. No-op when `flags` is empty.
 */
export function ImportantShellHint({
  flags,
  children,
}: {
  flags: ImportantShellFlag[]
  children: ReactNode
}) {
  if (flags.length === 0) return children

  return (
    <span
      data-important-shell=""
      title={formatImportantShellTitle(flags)}
      className="relative inline-flex shrink-0 overflow-visible text-violet-500"
    >
      {children}
      {flags.map((flag, index) => {
        const Icon = IMPORTANT_SHELL_ICONS[flag]
        return (
          <Icon
            key={flag}
            data-important-shell-badge={flag}
            aria-hidden
            className="pointer-events-none absolute top-0 size-full text-violet-500"
            style={{
              right: `${-50 * (index + 1)}%`,
              zIndex: index + 1,
            }}
            strokeWidth={2}
          />
        )
      })}
    </span>
  )
}

/**
 * Muted cwd chip for a leading `cd <dir>` lifted out of the collapsed command.
 * Full path stays on `title` so hover still reveals it.
 */
export function ShellCwdChip({
  label,
  path,
  compact = false,
}: {
  label: string
  path: string
  compact?: boolean
}) {
  return (
    <span
      data-cwd-chip=""
      title={path}
      className={
        compact
          ? 'max-w-[7rem] shrink-0 truncate rounded bg-muted/60 px-1 text-[0.625rem] font-sans leading-none text-muted-foreground/70'
          : 'max-w-[9rem] shrink-0 truncate rounded bg-muted/60 px-1 text-[0.6875rem] font-sans leading-none text-muted-foreground/70'
      }
    >
      {label}
    </span>
  )
}

/**
 * Collapsed-row bash highlighting for the single-line command "pill".
 *
 * Renders inline, forced single-line (newlines collapsed), so the parent pill's
 * `truncate` still applies. Falls back to the raw command text while the
 * highlighter loads or if it errors, so the pill is never empty and always
 * shows the real command.
 */
export function ShellCommandInline({ command }: { command: string }) {
  const syntaxTheme = useResolvedSyntaxTheme()
  const { html, error } = useSyntaxHighlighting(command, 'bash', syntaxTheme)

  if (error || !html) {
    return <>{command}</>
  }

  // Deliberately NOT `font-mono`: the global `.font-mono` rule forces
  // font-size: var(--chat-font-size) !important (16px), which would blow the
  // small pill up far bigger than sibling tool-call pills. Shiki's <pre>/<code>
  // still render monospace via the global `code, pre` font-family rule, and
  // font-size then inherits the pill's own size (text-[0.6875rem] / [0.625rem]).
  return (
    <span
      className="[&_.line]:!inline [&_code]:!inline [&_code]:!bg-transparent [&_pre]:!m-0 [&_pre]:!inline [&_pre]:!whitespace-nowrap [&_pre]:!bg-transparent [&_pre]:!p-0"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

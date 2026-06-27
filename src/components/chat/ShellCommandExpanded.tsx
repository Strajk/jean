import { useEffect, useMemo, useState } from 'react'
import { stripAnsi } from '@/lib/strip-ansi'
import { formatShellCommand } from '@/lib/shell-format'
import { useSyntaxHighlighting } from '@/hooks/useSyntaxHighlighting'
import { useTheme } from '@/hooks/use-theme'
import { usePreferences } from '@/services/preferences'
import type { SyntaxTheme } from '@/types/preferences'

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
 * Renders bash code with Shiki highlighting, resolving the user's syntax theme
 * for the active light/dark mode. Falls back to plain monospace while the
 * highlighter loads or if it errors — readability degrades gracefully, never
 * blocks.
 */
function HighlightedShell({ code }: { code: string }) {
  const { theme } = useTheme()
  const { data: preferences } = usePreferences()

  // Resolve 'system' to the actual light/dark mode (mirrors FileContentModal).
  const resolvedTheme = useMemo((): 'dark' | 'light' => {
    if (theme === 'system') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
    }
    return theme
  }, [theme])

  const syntaxTheme: SyntaxTheme =
    resolvedTheme === 'dark'
      ? (preferences?.syntax_theme_dark ?? 'vitesse-black')
      : (preferences?.syntax_theme_light ?? 'github-light')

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

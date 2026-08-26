import type { ReactNode } from 'react'
import { CheckCircle2, PanelTopOpen } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ProjectAvatar } from '@/components/ui/project-avatar'
import { SessionSavedIndicator } from '@/components/chat/SessionSavedIndicator'
import {
  type SessionListItem,
  formatRelativeTime,
  getSessionStatus,
  isSaved,
} from '@/lib/session-utils'
import type { Project } from '@/types/projects'

// Greedy left-to-right subsequence match. Returns indices in `text` where each
// query character lands, or null if the query isn't a subsequence of the text.
// Independent of cmdk's scorer (which doesn't expose positions) — it just exists
// so we can paint the matched glyphs in the result rows.
export function fuzzyMatchPositions(
  text: string,
  query: string
): number[] | null {
  if (!query) return null
  const t = text.toLowerCase()
  const q = query.toLowerCase()
  const positions: number[] = []
  let qi = 0
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) {
      positions.push(i)
      qi++
    }
  }
  return qi === q.length ? positions : null
}

/** Paints the glyphs of `text` that fuzzy-match `query` with a subtle highlight. */
export function Highlight({
  text,
  query,
}: {
  text: string
  query: string
}): ReactNode {
  const trimmed = query.trim()
  if (!trimmed) return text
  const positions = fuzzyMatchPositions(text, trimmed)
  if (!positions || positions.length === 0) return text

  const set = new Set(positions)
  const out: ReactNode[] = []
  let buffer = ''
  let bufferIsMatch = false
  const flush = () => {
    if (!buffer) return
    out.push(
      bufferIsMatch ? (
        <mark
          key={out.length}
          className="rounded-[2px] bg-yellow-400/40 text-inherit dark:bg-yellow-400/30"
        >
          {buffer}
        </mark>
      ) : (
        <span key={out.length}>{buffer}</span>
      )
    )
  }
  for (let i = 0; i < text.length; i++) {
    const isMatch = set.has(i)
    if (i === 0) {
      buffer = text.charAt(i)
      bufferIsMatch = isMatch
      continue
    }
    if (isMatch === bufferIsMatch) {
      buffer += text.charAt(i)
    } else {
      flush()
      buffer = text.charAt(i)
      bufferIsMatch = isMatch
    }
  }
  flush()
  return <>{out}</>
}

interface SessionRowProps {
  item: SessionListItem
  /** Resolved project (for the icon); undefined falls back to a letter avatar. */
  project?: Project
  /** Query to highlight in the session/worktree text. */
  highlightQuery?: string
  /**
   * Query to highlight in the project name. Defaults to `highlightQuery`.
   * Cmd+P splits its query on `>` (project on the left, session on the right),
   * so it needs to highlight the project column with a different substring than
   * the session/worktree text.
   */
  projectHighlightQuery?: string
  /** Dim the row (e.g. already-read items in the Finished tab). */
  dimmed?: boolean
  /** Show the leading status icon (Finished/History want it; keep consistent). */
  showStatus?: boolean
  /**
   * Show the project name (with its icon) inline. On for flat lists like the
   * unified picker where there's no project grouping to tell sessions apart;
   * off for Cmd+P, which already groups under a project heading.
   */
  showProjectName?: boolean
  /** Render the hover detach button (native only). */
  detachAvailable?: boolean
  onDetach?: () => void
  /** Bookmark slot number (1-9) shown as a leading badge on the Bookmarks tab. */
  slot?: number
}

/**
 * The shared session row rendered by every session surface (History, Finished,
 * and the Cmd+P Go-to-Session palette) so a session always looks the same and is
 * quick to scan: [project icon+name] [status] name [saved] [branch] … time [detach].
 *
 * Renders only the *inner content* of a row — callers wrap it in their own
 * `CommandItem` (cmdk) so filtering/selection semantics stay per-surface.
 */
export function SessionRow({
  item,
  project,
  highlightQuery = '',
  projectHighlightQuery,
  dimmed = false,
  showStatus = true,
  showProjectName = true,
  detachAvailable = false,
  onDetach,
  slot,
}: SessionRowProps): React.ReactElement {
  const status = getSessionStatus(item.session)
  const StatusIcon = status?.icon ?? CheckCircle2
  const projectQuery = projectHighlightQuery ?? highlightQuery

  return (
    <div
      className={cn(
        'flex min-w-0 flex-1 items-center gap-2',
        dimmed && 'opacity-50'
      )}
    >
      {slot !== undefined && (
        <span
          className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[10px] font-semibold leading-none text-primary tabular-nums"
          title={`Bookmark ${slot} — recall with Ctrl+${slot}`}
        >
          {slot}
        </span>
      )}
      {/* Project column — fixed width so session names line up across rows
          (table-like). Truncates when the name is longer than the column. */}
      {showProjectName ? (
        <span className="flex w-[6rem] shrink-0 items-center gap-1.5 text-xs text-muted-foreground sm:w-[11rem]">
          <ProjectAvatar project={project} size={16} />
          <span className="truncate">
            <Highlight text={item.projectName} query={projectQuery} />
          </span>
        </span>
      ) : (
        <ProjectAvatar project={project} size={16} />
      )}
      {showStatus && (
        <StatusIcon
          className={cn(
            'h-3.5 w-3.5 shrink-0',
            status?.className ?? 'text-muted-foreground'
          )}
        />
      )}
      {/* Session name — the flexible column that soaks up remaining width. */}
      <span className="min-w-0 flex-1 truncate">
        <Highlight text={item.session.name} query={highlightQuery} />
      </span>
      <SessionSavedIndicator saved={isSaved(item.session)} />
      {/* Branch/worktree — secondary, so drop it on the smallest widths. */}
      <span className="hidden max-w-[10rem] shrink-0 truncate text-xs text-muted-foreground sm:inline">
        <Highlight text={item.worktreeName} query={highlightQuery} />
      </span>
      {/* Time column — fixed width, right-aligned so timestamps form a column. */}
      <span className="w-16 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
        {formatRelativeTime(item.session.updated_at)}
      </span>
      {detachAvailable && (
        <button
          type="button"
          aria-label={`Detach ${item.session.name}`}
          title="Detach session without opening it in the main window"
          className="-mr-1 ml-1 rounded-sm p-1 text-muted-foreground opacity-0 transition-colors group-hover/row:opacity-70 hover:bg-accent hover:!opacity-100 hover:text-foreground"
          onMouseDown={event => {
            event.preventDefault()
            event.stopPropagation()
          }}
          onClick={event => {
            event.preventDefault()
            event.stopPropagation()
            onDetach?.()
          }}
        >
          <PanelTopOpen className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}

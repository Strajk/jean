import { Clock, Moon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { canOpenInEditor } from '@/lib/environment'
import { cronSourceTitle, openProjectCronDefinition } from '@/lib/project-cron'

/**
 * Small glyph shown next to a machine-created session so it's distinguishable at
 * a glance from user-created ones. Driven by the immutable `Session.source`
 * field (set by the backend), so — unlike a label — it can't be removed by the
 * user and needs no extra persistence. Renders nothing for user-created
 * sessions (source undefined) or unrecognized sources.
 *
 * Cron sessions are clickable: they jump to the named entry in
 * `.agents/crons.yaml` at the defining line. See xx-project-cron.md.
 */
const SOURCE_CONFIG: Record<string, { icon: typeof Clock; title: string }> = {
  cron: { icon: Clock, title: 'Created by project cron' },
  nightshift: { icon: Moon, title: 'Created by Nightshift' },
}

export function SessionSourceIndicator({
  source,
  cronId,
  sessionName,
  projectPath,
  className,
}: {
  source?: string
  cronId?: string
  sessionName?: string
  projectPath?: string
  className?: string
}) {
  const config = source ? SOURCE_CONFIG[source] : undefined
  if (!config) return null

  const Icon = config.icon
  const isCron = source === 'cron'
  const title = isCron
    ? cronSourceTitle({
        source,
        cron_id: cronId,
        name: sessionName,
      })
    : config.title
  const clickable = isCron && canOpenInEditor()
  const hoverTitle = clickable ? `${title} — click to open definition` : title

  return (
    <span
      title={hoverTitle}
      aria-label={hoverTitle}
      className={cn(
        'inline-flex shrink-0 items-center text-muted-foreground/60',
        clickable &&
          'cursor-pointer rounded-sm hover:text-foreground hover:bg-muted/80',
        className
      )}
      onClick={
        clickable
          ? event => {
              event.preventDefault()
              event.stopPropagation()
              void openProjectCronDefinition({
                projectPath,
                cronId,
                source,
                sessionName,
              })
            }
          : undefined
      }
      onPointerDown={clickable ? event => event.stopPropagation() : undefined}
    >
      <Icon className="h-3 w-3" />
    </span>
  )
}

import { Clock, Moon } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Small glyph shown next to a machine-created session so it's distinguishable at
 * a glance from user-created ones. Driven by the immutable `Session.source`
 * field (set by the backend), so — unlike a label — it can't be removed by the
 * user and needs no extra persistence. Renders nothing for user-created
 * sessions (source undefined) or unrecognized sources.
 *
 * Currently the only automated sources are the project cron scheduler and
 * Nightshift; see xx-project-cron.md.
 */
const SOURCE_CONFIG: Record<
  string,
  { icon: typeof Clock; title: string }
> = {
  cron: { icon: Clock, title: 'Created by project cron' },
  nightshift: { icon: Moon, title: 'Created by Nightshift' },
}

export function SessionSourceIndicator({
  source,
  className,
}: {
  source?: string
  className?: string
}) {
  const config = source ? SOURCE_CONFIG[source] : undefined
  if (!config) return null

  const Icon = config.icon
  return (
    <Icon
      className={cn('h-3 w-3 shrink-0 text-muted-foreground/60', className)}
      aria-label={config.title}
    />
  )
}

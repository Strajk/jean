import { memo } from 'react'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import { formatDayDividerLabel, localDayKey } from './time-utils'

interface DayDividerProps {
  timestamp: number
  now?: Date | number
  className?: string
}

/**
 * Horizontal rule between chat messages when the local calendar day changes.
 */
export const DayDivider = memo(function DayDivider({
  timestamp,
  now,
  className,
}: DayDividerProps) {
  const label = formatDayDividerLabel(timestamp, now)
  if (!label) return null

  return (
    <div
      role="separator"
      aria-label={label}
      data-testid="day-divider"
      data-day={localDayKey(timestamp) ?? undefined}
      className={cn(
        'relative my-3 flex items-center justify-center py-1',
        className
      )}
    >
      <Separator className="absolute inset-x-0 top-1/2" />
      <span className="bg-background text-muted-foreground relative px-3 text-[11px] font-medium tracking-wide">
        {label}
      </span>
    </div>
  )
})

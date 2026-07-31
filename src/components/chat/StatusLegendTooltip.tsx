import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import {
  StatusIndicator,
  type IndicatorStatus,
  type IndicatorVariant,
} from '@/components/ui/status-indicator'
import { statusConfig, type SessionStatus } from './session-card-utils'
import { cn } from '@/lib/utils'

// The status dot alone can't communicate what e.g. a blinking yellow dot means.
// Users couldn't tell "Permission" (needs approval) from "Waiting" (needs an
// answer) — both are yellow. This legend shows every status at once and
// highlights the current one, so a single hover both reports the value AND
// teaches the whole status system. Ordered as a rough session lifecycle so it
// reads top-to-bottom.
const STATUS_LEGEND: { status: SessionStatus; description: string }[] = [
  { status: 'idle', description: 'At rest — no run in progress' },
  { status: 'planning', description: 'Running in plan mode (read-only)' },
  { status: 'vibing', description: 'Running in build mode' },
  { status: 'yoloing', description: 'Running in yolo mode — auto-approves tools' },
  { status: 'waiting', description: 'Paused — needs your answer or plan approval' },
  {
    status: 'permission',
    description: 'Needs you to approve a tool before continuing',
  },
  { status: 'review', description: 'Changes are ready for you to review' },
  { status: 'completed', description: 'Run finished' },
]

interface StatusLegendTooltipProps {
  /** Indicator visuals for the trigger dot. */
  status: IndicatorStatus
  variant?: IndicatorVariant
  /** The session status to highlight in the legend (omit for no highlight). */
  current?: SessionStatus
  /** Classes forwarded to the trigger dot (size, etc.). */
  className?: string
  side?: 'top' | 'right' | 'bottom' | 'left'
}

export function StatusLegendTooltip({
  status,
  variant,
  current,
  className,
  side = 'right',
}: StatusLegendTooltipProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* Wrap in a span so the asChild trigger has a DOM node to attach to;
            title="" suppresses the native tooltip this custom legend replaces. */}
        <span className="inline-flex shrink-0 items-center">
          <StatusIndicator
            status={status}
            variant={variant}
            label=""
            className={className}
          />
        </span>
      </TooltipTrigger>
      <TooltipContent side={side} className="w-max max-w-[min(24rem,90vw)] p-0">
        <div className="border-b border-border px-3 py-1.5 text-[11px] font-medium text-muted-foreground">
          Session status
        </div>
        <ul className="py-1">
          {STATUS_LEGEND.map(({ status: legendStatus, description }) => {
            const config = statusConfig[legendStatus]
            const isCurrent = legendStatus === current
            return (
              <li
                key={legendStatus}
                className={cn(
                  'flex items-center gap-2 px-3 py-1',
                  isCurrent && 'bg-accent'
                )}
              >
                <StatusIndicator
                  status={config.indicatorStatus}
                  variant={config.indicatorVariant}
                  label=""
                  className="h-2 w-2 shrink-0"
                />
                <span
                  className={cn(
                    'w-20 shrink-0 whitespace-nowrap text-xs',
                    isCurrent
                      ? 'font-semibold text-foreground'
                      : 'text-foreground/80'
                  )}
                >
                  {config.label}
                </span>
                {/* No wrapping — let the tooltip grow to fit the longest row. */}
                <span className="whitespace-nowrap text-[11px] leading-tight text-muted-foreground">
                  {description}
                </span>
              </li>
            )
          })}
        </ul>
      </TooltipContent>
    </Tooltip>
  )
}

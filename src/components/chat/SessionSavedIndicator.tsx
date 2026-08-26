import { Bookmark } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Small filled bookmark ribbon shown next to a session that is parked for later.
 * Distinct from the numbered RTS bookmark badge (a circle with a slot number):
 * this is the Slack-style Saved marker. Renders nothing when the session is not
 * saved. See .strajk/customizations/xx-saved-sessions.md.
 */
export function SessionSavedIndicator({
  saved,
  className,
}: {
  saved: boolean
  className?: string
}) {
  if (!saved) return null

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center text-blue-500',
        className
      )}
      title="Saved for later"
      aria-label="Saved for later"
    >
      <Bookmark className="h-3 w-3 fill-current" />
    </span>
  )
}

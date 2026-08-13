import { useSessionBookmarksStore } from '@/store/session-bookmarks-store'
import { cn } from '@/lib/utils'

/**
 * Small numbered badge shown next to a session (mirrors the colored label dot)
 * when the session is assigned to a bookmark slot. The slot number is essential
 * — unlike a label, a bookmark's whole identity is "which Ctrl+<n> recalls it"
 * (and which Option+<n> assigned it).
 */
export function SessionBookmarkIndicator({
  sessionId,
  className,
}: {
  sessionId: string
  className?: string
}) {
  // Subscribe to the store so the badge appears/disappears/renumbers live as
  // bookmarks are assigned or cleared. Selector returns a primitive (slot number
  // or undefined), so Object.is equality avoids needless re-renders.
  const slot = useSessionBookmarksStore(state => {
    for (const [key, id] of Object.entries(state.bookmarks)) {
      if (id === sessionId) return Number(key)
    }
    return undefined
  })

  if (slot === undefined) return null

  return (
    <span
      className={cn(
        'shrink-0 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-primary/15 text-[9px] font-semibold leading-none text-primary tabular-nums',
        className
      )}
      title={`Bookmark ${slot} — recall with Ctrl+${slot}, assign with Option+${slot}`}
    >
      {slot}
    </span>
  )
}

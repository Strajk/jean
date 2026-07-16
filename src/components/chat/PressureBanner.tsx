import { useCallback } from 'react'
import { Gauge, X } from 'lucide-react'
import { useChatStore } from '@/store/chat-store'
import { Button } from '@/components/ui/button'

interface PressureBannerProps {
  sessionId: string | null
}

/**
 * Shown when pressure mode is on for the active session. Pressure auto-sends a
 * predefined "did you really finish?" nudge after each completed turn to
 * counter the tendency of LLMs to stop short of the full ask. The X toggles it
 * back off; `/pressure` toggles it on. Mirrors CodexGoalBanner styling.
 */
export function PressureBanner({ sessionId }: PressureBannerProps) {
  const enabled = useChatStore(state =>
    sessionId ? !!state.pressureSessions[sessionId] : false
  )

  const handleDisable = useCallback(() => {
    if (!sessionId) return
    useChatStore.getState().setPressure(sessionId, false)
  }, [sessionId])

  if (!sessionId || !enabled) return null

  return (
    <div className="mb-2 flex items-start gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
      <Gauge className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
      <div className="flex-1">
        <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Pressure
        </div>
        <div className="text-foreground">
          Auto-nudging the model to finish everything after each turn.
        </div>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
        onClick={handleDisable}
        aria-label="Turn off pressure mode"
      >
        <X className="h-3.5 w-3.5" />
      </Button>
    </div>
  )
}

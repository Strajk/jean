import { Compass, Loader2, X } from 'lucide-react'
import type { StewardSuggestions } from '@/types/chat'

// [strajk-fork] Non-blocking panel showing Steward's suggested next steps,
// pinned above the chat scroll area (same spirit as RecapBanner). The first
// suggestion is the recommended one. Clicking a suggestion drops it into the
// chat input for the user to review/edit before sending — Steward never sends
// or acts on anything itself. See xx-steward.md.
interface StewardPanelProps {
  result: StewardSuggestions | null
  isOpen: boolean
  onClose: () => void
  isGenerating?: boolean
  /** Called when the user picks a suggestion (populates the chat input). */
  onSelect: (text: string) => void
}

// The confidence score is surfaced subtly and is NOT acted on yet — it exists
// so a future auto-apply flow has the signal. Colour is a soft hint only.
function confidenceClass(confidence: number): string {
  if (confidence >= 80) return 'text-emerald-600 dark:text-emerald-400'
  if (confidence >= 50) return 'text-amber-600 dark:text-amber-400'
  return 'text-muted-foreground'
}

export function StewardPanel({
  result,
  isOpen,
  onClose,
  isGenerating,
  onSelect,
}: StewardPanelProps) {
  if (!isOpen) return null

  return (
    <div className="relative z-20 border-b border-border bg-muted/60 backdrop-blur-sm">
      <div className="mx-auto max-w-7xl px-4 md:px-6">
        <div className="flex items-start gap-2 py-2">
          <Compass className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />

          <div className="min-w-0 flex-1">
            {isGenerating && !result ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" />
                Consulting Steward...
              </div>
            ) : result && result.suggestions.length > 0 ? (
              <ul className="space-y-0.5">
                {result.suggestions.map((s, i) => (
                  <li key={`${i}-${s.text.slice(0, 24)}`}>
                    <button
                      type="button"
                      onClick={() => onSelect(s.text)}
                      className="group flex w-full items-start gap-2 rounded px-1.5 py-1 text-left hover:bg-muted"
                      title="Use this suggestion (fills the input)"
                    >
                      {i === 0 && (
                        <span className="mt-0.5 shrink-0 rounded bg-primary/15 px-1 text-[0.625rem] font-medium uppercase tracking-wide text-primary">
                          Recommended
                        </span>
                      )}
                      <span className="min-w-0 flex-1 text-xs text-foreground">
                        {s.text}
                      </span>
                      <span
                        className={`shrink-0 font-mono text-[0.625rem] tabular-nums ${confidenceClass(s.confidence)}`}
                        title="Confidence it could be applied safely without review (not acted on yet)"
                      >
                        {s.confidence}%
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">No suggestions</p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  )
}

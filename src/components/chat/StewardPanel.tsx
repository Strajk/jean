import { Compass, X } from 'lucide-react'
import type { StewardSuggestions } from '@/types/chat'

// [strajk-fork] Steward's suggested next steps, rendered inline at the very end
// of the conversation (right after the last message) — same spirit as the
// follow-up chips, and conceptually the same thing: "what would you send next".
// Steward is just the smarter/slower variant. Rendered as plain lines of
// clickable text (NOT badges/chips); the follow-up chips will be restyled to
// match this later. The generating/loading state is NOT shown here — it's
// surfaced by spinning the Compass trigger in the prompt input instead, so the
// suggestions area never shows a placeholder that shifts the layout.
//
// The first suggestion is the recommended one and is highlighted (bolder /
// full-contrast) rather than badged. Clicking a suggestion drops it into the
// chat input for the user to review/edit before sending — Steward never sends
// or acts on anything itself. See xx-steward.md.
interface StewardPanelProps {
  result: StewardSuggestions | null
  isOpen: boolean
  onClose: () => void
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
  onSelect,
}: StewardPanelProps) {
  // Only ever render once suggestions exist — the in-flight state lives on the
  // input's Compass icon, so there is nothing to show here while generating.
  if (!isOpen || !result || result.suggestions.length === 0) return null

  return (
    <div className="mt-3 flex flex-col gap-1">
      <div className="flex items-center gap-1.5">
        <Compass className="size-3 text-muted-foreground/60" />
        <span className="text-xs font-medium text-muted-foreground/60">
          Steward
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Dismiss Steward suggestions"
          className="ml-auto rounded p-0.5 text-muted-foreground/50 transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="size-3" />
        </button>
      </div>

      <div className="flex flex-col items-start">
        {result.suggestions.map((s, i) => (
          <button
            key={`${i}-${s.text.slice(0, 24)}`}
            type="button"
            onClick={() => onSelect(s.text)}
            title="Use this suggestion (fills the input)"
            className={`group flex w-full items-baseline gap-2 rounded px-1 py-0.5 text-left text-sm transition-colors hover:text-foreground cursor-pointer ${
              // Recommended (always first) is highlighted, not badged.
              i === 0 ? 'font-medium text-foreground' : 'text-foreground/70'
            }`}
          >
            <span className="min-w-0 flex-1 break-words">{s.text}</span>
            <span
              className={`shrink-0 font-mono text-[0.625rem] tabular-nums ${confidenceClass(s.confidence)}`}
              title="Confidence it could be applied safely without review (not acted on yet)"
            >
              {s.confidence}%
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

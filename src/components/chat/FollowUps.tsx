import { memo, useCallback } from 'react'
import { ArrowUpRight } from 'lucide-react'

// [STRAJK FORK] Clickable follow-up chips. The user's global recap instruction
// ends multi-step turns with a `## Follow-ups` bullet list of concrete next
// actions; rendering them as raw markdown makes the user retype the suggestion.
// Instead we parse them out (see follow-ups-utils.ts) and surface each as a chip.
//
// Plain click sends the follow-up immediately (the common case: "do this next").
// Opt/Alt+click only drops it into the prompt input so it stays reviewable and
// editable before it kicks off a run — starting a run spends tokens and is hard
// to undo, so the modifier is the safe escape hatch.
//
// Delivery is a same-mount window CustomEvent scoped by sessionId rather than a
// threaded prop: the chips live inside the same ChatWindow as the input, so the
// event can't be lost across a remount, and the sessionId guard keeps a second
// mounted ChatWindow (modal/detached) from also reacting.

export const FOLLOWUP_PREFILL_EVENT = 'chat:prefill-input'

export interface FollowUpPrefillDetail {
  text: string
  sessionId: string
  /** true = prefill and send now; false = only prefill (Opt/Alt+click). */
  send: boolean
}

interface FollowUpsProps {
  items: string[]
  sessionId: string
}

export const FollowUps = memo(function FollowUps({
  items,
  sessionId,
}: FollowUpsProps) {
  const handleSelect = useCallback(
    (text: string, e: React.MouseEvent) => {
      // Opt/Alt+click = prefill only (review before sending); plain = send now.
      const send = !e.altKey
      window.dispatchEvent(
        new CustomEvent<FollowUpPrefillDetail>(FOLLOWUP_PREFILL_EVENT, {
          detail: { text, sessionId, send },
        })
      )
    },
    [sessionId]
  )

  if (items.length === 0) return null

  return (
    <div className="mt-3 flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted-foreground/60">
        Follow-ups
      </span>
      <div className="flex flex-col items-start gap-1.5">
        {items.map((item, idx) => (
          <button
            key={`${idx}-${item}`}
            type="button"
            onClick={e => handleSelect(item, e)}
            title="Click to send · ⌥ click to edit in prompt first"
            className="group flex max-w-full items-start gap-1.5 rounded-md border border-border/60 bg-muted/20 px-2.5 py-1.5 text-left text-sm text-foreground/80 transition-colors hover:border-border hover:bg-muted/50 hover:text-foreground cursor-pointer"
          >
            <ArrowUpRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/50 group-hover:text-muted-foreground" />
            <span className="min-w-0 break-words">{item}</span>
          </button>
        ))}
      </div>
    </div>
  )
})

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
//
// Styled as plain lines of clickable text (no borders/pills) to match
// StewardPanel — the two render in the same slot at the end of the conversation
// and are conceptually the same thing ("what would you send next"), so looking
// different was pure noise. See xx-recap-followups.md / xx-steward.md.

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
    <div className="mt-3 flex flex-col gap-1">
      {/* Header mirrors StewardPanel's icon + label row. */}
      <div className="flex items-center gap-1.5">
        <ArrowUpRight className="size-3 text-muted-foreground/60" />
        <span className="text-xs font-medium text-muted-foreground/60">
          Follow-ups
        </span>
      </div>

      <div className="flex flex-col items-start">
        {items.map((item, idx) => (
          <button
            key={`${idx}-${item}`}
            type="button"
            onClick={e => handleSelect(item, e)}
            title="Click to send · ⌥ click to edit in prompt first"
            // Deliberately NOT full-width (Steward's rows are): a plain click
            // here starts a run, so the hit area hugs the text instead of
            // spanning the column and inviting stray clicks.
            className="group flex max-w-full items-baseline gap-2 rounded px-1 py-0.5 text-left text-sm text-foreground/70 transition-colors hover:text-foreground cursor-pointer"
          >
            <span className="min-w-0 break-words">{item}</span>
          </button>
        ))}
      </div>
    </div>
  )
})

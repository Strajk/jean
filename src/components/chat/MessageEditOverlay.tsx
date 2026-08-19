// [STRAJK FORK] Display-only message editor. See xx-edit-message-overlay.md.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { invoke } from '@/lib/transport'
import { cn } from '@/lib/utils'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { MESSAGE_REWRITE_PRESETS } from '@/lib/message-edit-overlay'

interface MessageEditOverlayProps {
  initialText: string
  hasSavedOverlay: boolean
  onSave: (text: string) => void
  onCancel: () => void
  onRevert: () => void
}

export function MessageEditOverlay({
  initialText,
  hasSavedOverlay,
  onSave,
  onCancel,
  onRevert,
}: MessageEditOverlayProps) {
  const [draft, setDraft] = useState(initialText)
  const [freeform, setFreeform] = useState('')
  const [rewriting, setRewriting] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    textareaRef.current?.focus()
    const el = textareaRef.current
    if (el) {
      el.selectionStart = el.value.length
      el.selectionEnd = el.value.length
    }
  }, [])

  const runRewrite = useCallback(
    async (instruction: string) => {
      const trimmed = instruction.trim()
      if (!trimmed || rewriting) return
      setRewriting(true)
      try {
        const rewritten = await invoke<string>('rewrite_message_text', {
          text: draft,
          instruction: trimmed,
        })
        if (rewritten.trim()) {
          setDraft(rewritten)
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : 'Failed to rewrite message'
        )
      } finally {
        setRewriting(false)
      }
    },
    [draft, rewriting]
  )

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onCancel()
        return
      }
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        onSave(draft)
      }
    },
    [draft, onCancel, onSave]
  )

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Textarea
        ref={textareaRef}
        value={draft}
        onChange={event => setDraft(event.target.value)}
        onKeyDown={handleKeyDown}
        disabled={rewriting}
        className="min-h-28 text-sm"
        aria-label="Edit message"
      />
      <div className="flex flex-wrap items-center gap-1">
        {MESSAGE_REWRITE_PRESETS.map(preset => (
          <button
            key={preset.id}
            type="button"
            disabled={rewriting}
            onClick={() => void runRewrite(preset.instruction)}
            className={cn(
              'inline-flex items-center rounded px-1.5 py-0.5 text-[11px] cursor-pointer transition-colors',
              'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
              'disabled:cursor-not-allowed disabled:opacity-50'
            )}
          >
            {preset.label}
          </button>
        ))}
      </div>
      <form
        className="flex min-w-0 items-center gap-1"
        onSubmit={event => {
          event.preventDefault()
          void runRewrite(freeform)
        }}
      >
        <Input
          value={freeform}
          onChange={event => setFreeform(event.target.value)}
          placeholder="rewrite with…"
          disabled={rewriting}
          className="h-7 text-xs"
          aria-label="Rewrite with instruction"
        />
        <button
          type="submit"
          disabled={rewriting || !freeform.trim()}
          className="inline-flex h-7 shrink-0 items-center rounded px-2 text-[11px] cursor-pointer text-muted-foreground hover:bg-muted/50 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
        >
          {rewriting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            'Rewrite'
          )}
        </button>
      </form>
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => onSave(draft)}
          disabled={rewriting}
          className="inline-flex items-center rounded px-2 py-1 text-[11px] cursor-pointer bg-muted/50 hover:bg-muted text-foreground disabled:cursor-not-allowed disabled:opacity-50"
        >
          Save
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={rewriting}
          className="inline-flex items-center rounded px-2 py-1 text-[11px] cursor-pointer text-muted-foreground hover:bg-muted/50 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
        >
          Cancel
        </button>
        {hasSavedOverlay && (
          <button
            type="button"
            onClick={onRevert}
            disabled={rewriting}
            className="inline-flex items-center rounded px-2 py-1 text-[11px] cursor-pointer text-muted-foreground hover:bg-muted/50 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
          >
            Revert
          </button>
        )}
      </div>
    </div>
  )
}

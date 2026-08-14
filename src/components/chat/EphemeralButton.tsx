// ============================================================================
// [STRAJK FORK] Composer secondary action: fire a disposable ephemeral prompt.
// ============================================================================
//
// Sits next to Send. Two modes:
//   - Composer has text → clicking runs that text as a read-only one-shot Grok
//     prompt against the full session transcript, without touching the thread.
//   - Composer is empty → clicking opens a menu of curated preset prompts
//     (red-team, pre-mortem, blind spots, …) so you can fire a useful
//     side-analysis without typing anything.
// The result streams into the docked `EphemeralPanel`. See
// `.strajk/customizations/xx-ephemeral-sessions.md`.

import { useEffect } from 'react'
import { Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { useChatStore } from '@/store/chat-store'
import {
  useEphemeralStore,
  startEphemeralRun,
  EPHEMERAL_PRESETS,
} from '@/store/ephemeral-store'

interface EphemeralButtonProps {
  activeSessionId: string | null | undefined
  activeWorktreePath: string | null | undefined
  hasInputValue: boolean
}

const BUTTON_CLASS = cn(
  'flex h-8 items-center justify-center px-2.5 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50',
  'text-muted-foreground hover:bg-muted/80 hover:text-amber-500'
)

export function EphemeralButton({
  activeSessionId,
  activeWorktreePath,
  hasInputValue,
}: EphemeralButtonProps) {
  // Disable while a run is already in flight for this session — single slot, and
  // re-firing mid-run would replace the loading result confusingly.
  const isRunning = useEphemeralStore(state =>
    activeSessionId ? state.runs[activeSessionId]?.status === 'loading' : false
  )
  const keptRun = useEphemeralStore(state =>
    activeSessionId ? state.runs[activeSessionId] : undefined
  )
  const dismissed = useEphemeralStore(state =>
    activeSessionId ? Boolean(state.dismissed[activeSessionId]) : false
  )
  // Controlled by the store so the Cmd+D shortcut can open the menu when the
  // composer is empty (see useMainWindowEventListeners).
  const presetMenuOpen = useEphemeralStore(state => state.presetMenuOpen)
  const setPresetMenuOpen = useEphemeralStore(state => state.setPresetMenuOpen)

  const enabled = Boolean(activeSessionId) && !isRunning
  const workingDir = activeWorktreePath ?? undefined
  const hasKeptResult = Boolean(keptRun) && dismissed

  // Reset a stale-open menu when the composer gains text (the dropdown branch
  // unmounts on switch to text-mode without firing onOpenChange).
  useEffect(() => {
    if (hasInputValue && presetMenuOpen) setPresetMenuOpen(false)
  }, [hasInputValue, presetMenuOpen, setPresetMenuOpen])

  const fire = (prompt: string) => {
    if (!activeSessionId || !prompt.trim()) return
    startEphemeralRun(activeSessionId, prompt, workingDir)
  }

  // Composer has text → run it directly (no menu). The prompt is preserved in
  // the panel, so we consume the composer text like a send would.
  if (hasInputValue) {
    const handleClick = () => {
      if (!activeSessionId) return
      const { inputDrafts, setInputDraft } = useChatStore.getState()
      const prompt = inputDrafts[activeSessionId] ?? ''
      if (!prompt.trim()) return
      fire(prompt)
      setInputDraft(activeSessionId, '')
    }
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={handleClick}
            disabled={!enabled}
            aria-label="Run ephemeral prompt"
            className={BUTTON_CLASS}
          >
            <Zap className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent>
          Run as ephemeral prompt — read-only, off-thread (Grok)
        </TooltipContent>
      </Tooltip>
    )
  }

  // Composer is empty → offer preset prompts. Controlled open state lets Cmd+D
  // pop the menu. Guard: only allow opening when enabled.
  return (
    <DropdownMenu
      open={presetMenuOpen && enabled}
      onOpenChange={setPresetMenuOpen}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              disabled={!enabled}
              aria-label="Ephemeral prompt presets"
              className={BUTTON_CLASS}
            >
              <Zap
                className={cn('size-3.5', hasKeptResult && 'text-amber-500')}
              />
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>
          {hasKeptResult
            ? 'Show last ephemeral result, or pick a new preset (Grok)'
            : 'Ephemeral prompt — pick a preset (Grok)'}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
          Disposable, read-only — reasoned over this conversation
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {hasKeptResult && activeSessionId && (
          <>
            <DropdownMenuItem
              onSelect={() =>
                useEphemeralStore.getState().showPanel(activeSessionId)
              }
              className="flex flex-col items-start gap-0.5"
            >
              <span className="text-sm font-medium">Show last result</span>
              <span className="line-clamp-2 text-[11px] text-muted-foreground">
                {keptRun?.prompt}
              </span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {EPHEMERAL_PRESETS.map(preset => (
          <DropdownMenuItem
            key={preset.label}
            onSelect={() => fire(preset.prompt)}
            className="flex flex-col items-start gap-0.5"
          >
            <span className="text-sm font-medium">{preset.label}</span>
            <span className="text-[11px] text-muted-foreground">
              {preset.hint}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

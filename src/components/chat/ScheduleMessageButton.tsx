// ============================================================================
// [STRAJK FORK] Composer secondary action: schedule a send into this session.
// ============================================================================
//
// Sits next to the ephemeral prompt button. Opens a dialog to pick when (and
// optionally a repeat) the current composer text should be sent into this
// session. See `.strajk/customizations/xx-session-scheduled-messages.md`.

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Clock } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useChatStore } from '@/store/chat-store'
import {
  SESSION_SCHEDULE_QUERY_KEY,
  listSessionScheduledMessages,
} from '@/lib/session-schedule'
import { ScheduleMessageDialog } from './ScheduleMessageDialog'

interface ScheduleMessageButtonProps {
  activeSessionId: string | null | undefined
  worktreeId: string | null | undefined
  hasInputValue: boolean
}

const BUTTON_CLASS = cn(
  'relative flex h-8 items-center justify-center px-2.5 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50',
  'text-muted-foreground hover:bg-muted/80 hover:text-cyan-500'
)

export function ScheduleMessageButton({
  activeSessionId,
  worktreeId,
  hasInputValue,
}: ScheduleMessageButtonProps) {
  const [open, setOpen] = useState(false)
  const [initialPrompt, setInitialPrompt] = useState('')
  const enabled = Boolean(activeSessionId) && Boolean(worktreeId)
  const { data: items = [] } = useQuery({
    queryKey: SESSION_SCHEDULE_QUERY_KEY(activeSessionId ?? ''),
    queryFn: () => {
      if (!activeSessionId) return Promise.resolve([])
      return listSessionScheduledMessages(activeSessionId)
    },
    enabled,
  })
  const count = items.length
  const hasSchedules = count > 0

  const handleClick = () => {
    if (!activeSessionId || !worktreeId) return
    setInitialPrompt(useChatStore.getState().inputDrafts[activeSessionId] ?? '')
    setOpen(true)
  }

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={handleClick}
            disabled={!enabled}
            aria-label="Schedule message"
            className={BUTTON_CLASS}
          >
            <Clock
              className={cn('size-3.5', hasSchedules && 'text-cyan-500')}
            />
            {count > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-cyan-500 px-0.5 text-[9px] font-semibold text-white">
                {count}
              </span>
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent>
          {hasSchedules
            ? `${count} scheduled · click to add or cancel`
            : hasInputValue
              ? 'Schedule this message for later'
              : 'Schedule a message for later'}
        </TooltipContent>
      </Tooltip>
      {activeSessionId && worktreeId && (
        <ScheduleMessageDialog
          open={open}
          onOpenChange={setOpen}
          sessionId={activeSessionId}
          worktreeId={worktreeId}
          initialPrompt={initialPrompt}
          clearComposerOnSuccess={hasInputValue}
        />
      )}
    </>
  )
}

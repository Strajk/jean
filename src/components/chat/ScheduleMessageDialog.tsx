import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Clock, Trash2 } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import {
  SESSION_SCHEDULE_QUERY_KEY,
  applyRelativePreset,
  cancelSessionScheduledMessage,
  combineLocalDateAndTime,
  dateToTimeInput,
  formatFireAt,
  formatRepeat,
  listSessionScheduledMessages,
  scheduleSessionMessage,
  toUnixSeconds,
} from '@/lib/session-schedule'
import { useChatStore } from '@/store/chat-store'
import type { SessionScheduleRepeat } from '@/types/chat'

interface ScheduleMessageDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  sessionId: string
  worktreeId: string
  initialPrompt: string
  clearComposerOnSuccess: boolean
}

const PRESETS: {
  kind: Parameters<typeof applyRelativePreset>[0]
  label: string
}[] = [
  { kind: '15m', label: '15 min' },
  { kind: '1h', label: '1 hour' },
  { kind: '4h', label: '4 hours' },
  { kind: 'tomorrow-9', label: 'Tomorrow 9:00' },
  { kind: 'tomorrow-noon', label: 'Tomorrow noon' },
]

type RepeatChoice =
  | 'none'
  | 'hours-1'
  | 'hours-4'
  | 'days-1'
  | 'weeks-1'
  | 'custom'

function repeatFromChoice(
  choice: RepeatChoice,
  customN: number,
  customUnit: SessionScheduleRepeat['unit']
): SessionScheduleRepeat | null {
  if (choice === 'none') return null
  if (choice === 'hours-1') return { unit: 'hours', n: 1 }
  if (choice === 'hours-4') return { unit: 'hours', n: 4 }
  if (choice === 'days-1') return { unit: 'days', n: 1 }
  if (choice === 'weeks-1') return { unit: 'weeks', n: 1 }
  return { unit: customUnit, n: Math.max(1, customN) }
}

export function ScheduleMessageDialog({
  open,
  onOpenChange,
  sessionId,
  worktreeId,
  initialPrompt,
  clearComposerOnSuccess,
}: ScheduleMessageDialogProps) {
  const queryClient = useQueryClient()
  const [prompt, setPrompt] = useState(initialPrompt)
  const [when, setWhen] = useState(() => applyRelativePreset('4h'))
  const [repeatChoice, setRepeatChoice] = useState<RepeatChoice>('none')
  const [customN, setCustomN] = useState(1)
  const [customUnit, setCustomUnit] =
    useState<SessionScheduleRepeat['unit']>('days')
  const [submitting, setSubmitting] = useState(false)

  const { data: items = [] } = useQuery({
    queryKey: SESSION_SCHEDULE_QUERY_KEY(sessionId),
    queryFn: () => listSessionScheduledMessages(sessionId),
    enabled: open && Boolean(sessionId),
  })

  useEffect(() => {
    if (!open) return
    setPrompt(initialPrompt)
    setWhen(applyRelativePreset('4h'))
    setRepeatChoice('none')
    setCustomN(1)
    setCustomUnit('days')
  }, [open, initialPrompt])

  const fireAtUnix = useMemo(() => toUnixSeconds(when), [when])
  const timeValue = dateToTimeInput(when)
  const canSubmit = prompt.trim().length > 0 && fireAtUnix * 1000 > Date.now()

  const handlePreset = (kind: Parameters<typeof applyRelativePreset>[0]) => {
    setWhen(applyRelativePreset(kind))
  }

  const handleDateChange = (date: Date | undefined) => {
    if (!date) return
    setWhen(combineLocalDateAndTime(date, timeValue))
  }

  const handleTimeChange = (time: string) => {
    setWhen(combineLocalDateAndTime(when, time))
  }

  const handleSchedule = async () => {
    if (!canSubmit) return
    setSubmitting(true)
    try {
      await scheduleSessionMessage({
        sessionId,
        worktreeId,
        prompt: prompt.trim(),
        fireAtUnix,
        repeat: repeatFromChoice(repeatChoice, customN, customUnit),
      })
      if (clearComposerOnSuccess) {
        useChatStore.getState().setInputDraft(sessionId, '')
      }
      await queryClient.invalidateQueries({
        queryKey: SESSION_SCHEDULE_QUERY_KEY(sessionId),
      })
      toast.success(`Scheduled ${formatFireAt(fireAtUnix)}`)
      onOpenChange(false)
    } catch (error) {
      toast.error(`Failed to schedule: ${error}`)
    } finally {
      setSubmitting(false)
    }
  }

  const handleCancelItem = async (itemId: string) => {
    try {
      await cancelSessionScheduledMessage(sessionId, itemId)
      await queryClient.invalidateQueries({
        queryKey: SESSION_SCHEDULE_QUERY_KEY(sessionId),
      })
    } catch (error) {
      toast.error(`Failed to cancel: ${error}`)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-4 p-4 sm:max-w-md">
        <DialogHeader className="space-y-1 pr-6">
          <DialogTitle className="text-base font-semibold">
            Schedule message
          </DialogTitle>
          <DialogDescription className="text-xs leading-5">
            Sends into this session later. Skipped if the session is busy at
            that time — not queued.
          </DialogDescription>
        </DialogHeader>

        {items.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-muted-foreground">
              Upcoming
            </div>
            <ul className="max-h-32 space-y-1 overflow-y-auto">
              {items.map(item => (
                <li
                  key={item.id}
                  className="flex items-start gap-2 rounded-md border border-border/60 px-2 py-1.5"
                >
                  <Clock className="mt-0.5 size-3.5 shrink-0 text-cyan-500" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{item.prompt}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {formatFireAt(item.next_fire_at_unix)}
                      {item.repeat ? ` · ${formatRepeat(item.repeat)}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-destructive"
                    aria-label="Cancel scheduled message"
                    onClick={() => void handleCancelItem(item.id)}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="schedule-prompt">Message</Label>
            <Textarea
              id="schedule-prompt"
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              placeholder="What should this session do later?"
              className="min-h-20"
            />
          </div>

          <div className="grid gap-1.5">
            <Label>When</Label>
            <div className="flex flex-wrap gap-1">
              {PRESETS.map(preset => (
                <Button
                  key={preset.kind}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-[11px]"
                  onClick={() => handlePreset(preset.kind)}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <DatePicker value={when} onChange={handleDateChange} />
              <Input
                type="time"
                value={timeValue}
                onChange={e => handleTimeChange(e.target.value)}
                className="w-[7.5rem]"
              />
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="schedule-repeat">Repeat</Label>
            <NativeSelect
              id="schedule-repeat"
              value={repeatChoice}
              onChange={e => setRepeatChoice(e.target.value as RepeatChoice)}
              className="w-full"
            >
              <NativeSelectOption value="none">
                Does not repeat
              </NativeSelectOption>
              <NativeSelectOption value="hours-1">
                Every hour
              </NativeSelectOption>
              <NativeSelectOption value="hours-4">
                Every 4 hours
              </NativeSelectOption>
              <NativeSelectOption value="days-1">Every day</NativeSelectOption>
              <NativeSelectOption value="weeks-1">
                Every week
              </NativeSelectOption>
              <NativeSelectOption value="custom">Custom…</NativeSelectOption>
            </NativeSelect>
            {repeatChoice === 'custom' && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Every</span>
                <Input
                  type="number"
                  min={1}
                  value={customN}
                  onChange={e => setCustomN(Number(e.target.value) || 1)}
                  className="w-16"
                />
                <NativeSelect
                  value={customUnit}
                  onChange={e =>
                    setCustomUnit(
                      e.target.value as SessionScheduleRepeat['unit']
                    )
                  }
                >
                  <NativeSelectOption value="hours">hours</NativeSelectOption>
                  <NativeSelectOption value="days">days</NativeSelectOption>
                  <NativeSelectOption value="weeks">weeks</NativeSelectOption>
                </NativeSelect>
              </div>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
          <Button
            type="button"
            onClick={() => void handleSchedule()}
            disabled={!canSubmit || submitting}
          >
            Schedule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

import { invoke } from '@/lib/transport'
import type {
  SessionScheduleRepeat,
  SessionScheduledMessage,
} from '@/types/chat'

export const SESSION_SCHEDULE_QUERY_KEY = (sessionId: string) =>
  ['session-scheduled-messages', sessionId] as const

export function padTimePart(n: number): string {
  return String(n).padStart(2, '0')
}

export function dateToTimeInput(date: Date): string {
  return `${padTimePart(date.getHours())}:${padTimePart(date.getMinutes())}`
}

export function combineLocalDateAndTime(date: Date, time: string): Date {
  const [hoursPart, minutesPart] = time.split(':')
  const hours = Number(hoursPart)
  const minutes = Number(minutesPart)
  const next = new Date(date)
  next.setHours(
    Number.isFinite(hours) ? hours : 0,
    Number.isFinite(minutes) ? minutes : 0,
    0,
    0
  )
  return next
}

export function toUnixSeconds(date: Date): number {
  return Math.floor(date.getTime() / 1000)
}

export function formatRepeat(repeat?: SessionScheduleRepeat | null): string {
  if (!repeat) return 'Does not repeat'
  const n = Math.max(1, repeat.n)
  if (repeat.unit === 'hours') {
    return n === 1 ? 'every hour' : `every ${n} hours`
  }
  if (repeat.unit === 'weeks') {
    return n === 1 ? 'every week' : `every ${n} weeks`
  }
  return n === 1 ? 'every day' : `every ${n} days`
}

export function formatFireAt(unix: number, nowMs = Date.now()): string {
  const ms = unix * 1000
  const diff = ms - nowMs
  if (diff <= 0) return 'due'
  if (diff < 60_000) return 'in under a minute'
  if (diff < 3_600_000) {
    const minutes = Math.round(diff / 60_000)
    return minutes === 1 ? 'in 1 minute' : `in ${minutes} minutes`
  }
  if (diff < 36 * 3_600_000) {
    const hours = Math.round(diff / 3_600_000)
    return hours === 1 ? 'in 1 hour' : `in ${hours} hours`
  }
  return new Date(ms).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function applyRelativePreset(
  kind: '15m' | '1h' | '4h' | 'tomorrow-9' | 'tomorrow-noon'
): Date {
  const now = new Date()
  if (kind === '15m') return new Date(now.getTime() + 15 * 60_000)
  if (kind === '1h') return new Date(now.getTime() + 60 * 60_000)
  if (kind === '4h') return new Date(now.getTime() + 4 * 60 * 60_000)
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  tomorrow.setHours(kind === 'tomorrow-9' ? 9 : 12, 0, 0, 0)
  return tomorrow
}

export async function scheduleSessionMessage(args: {
  sessionId: string
  worktreeId: string
  prompt: string
  fireAtUnix: number
  repeat?: SessionScheduleRepeat | null
}): Promise<SessionScheduledMessage> {
  return invoke<SessionScheduledMessage>('schedule_session_message', {
    sessionId: args.sessionId,
    worktreeId: args.worktreeId,
    prompt: args.prompt,
    fireAtUnix: args.fireAtUnix,
    repeat: args.repeat ?? null,
  })
}

export async function listSessionScheduledMessages(
  sessionId: string
): Promise<SessionScheduledMessage[]> {
  return invoke<SessionScheduledMessage[]>('list_session_scheduled_messages', {
    sessionId,
  })
}

export async function cancelSessionScheduledMessage(
  sessionId: string,
  itemId: string
): Promise<boolean> {
  return invoke<boolean>('cancel_session_scheduled_message', {
    sessionId,
    itemId,
  })
}

export function sessionHasScheduledMessages(session: {
  scheduled_wakeup?: unknown
  scheduled_messages?: SessionScheduledMessage[]
}): boolean {
  return (
    Boolean(session.scheduled_wakeup) ||
    (session.scheduled_messages?.length ?? 0) > 0
  )
}

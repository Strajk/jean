import type { ChatMessage } from '@/types/chat'

/**
 * ChatMessage.timestamp is unix seconds; some callers pass unix ms.
 * Treat values below the ms-epoch cutoff as seconds.
 */
export function messageTimestampMs(timestamp: number): number | null {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return null
  return timestamp < 1_000_000_000_000 ? timestamp * 1000 : timestamp
}

function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

/** Local calendar day as `YYYY-MM-DD`, or null when the timestamp is unusable. */
export function localDayKey(timestamp: number): string | null {
  const ms = messageTimestampMs(timestamp)
  if (ms == null) return null
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return null
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Label for a transcript day divider: "Today", "Yesterday", or a short date.
 */
export function formatDayDividerLabel(
  timestamp: number,
  now: Date | number = new Date(),
  locale?: string
): string | null {
  const ms = messageTimestampMs(timestamp)
  if (ms == null) return null

  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return null

  const nowDate = now instanceof Date ? now : new Date(now)
  if (isSameLocalDay(date, nowDate)) return 'Today'

  const yesterday = new Date(nowDate)
  yesterday.setDate(yesterday.getDate() - 1)
  if (isSameLocalDay(date, yesterday)) return 'Yesterday'

  return date.toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === nowDate.getFullYear()
      ? {}
      : { year: 'numeric' }),
  })
}

/** True when `current` is on a different local day than `previous` (or is first). */
export function shouldInsertDayDivider(
  previousTimestamp: number | undefined,
  currentTimestamp: number
): boolean {
  const currentKey = localDayKey(currentTimestamp)
  if (!currentKey) return false
  if (previousTimestamp == null) return true
  return localDayKey(previousTimestamp) !== currentKey
}

/**
 * Wall-clock time for a chat message. Same calendar day as `now` → time only
 * (e.g. "3:04 PM"). Any other day also includes the date.
 */
export function formatMessageTimestamp(
  timestamp: number,
  now: Date | number = new Date(),
  locale?: string
): string | null {
  const ms = messageTimestampMs(timestamp)
  if (ms == null) return null

  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return null

  const nowDate = now instanceof Date ? now : new Date(now)
  const timeOptions: Intl.DateTimeFormatOptions = {
    hour: 'numeric',
    minute: '2-digit',
  }

  if (isSameLocalDay(date, nowDate)) {
    return date.toLocaleTimeString(locale, timeOptions)
  }

  return date.toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === nowDate.getFullYear()
      ? {}
      : { year: 'numeric' }),
    ...timeOptions,
  })
}

/**
 * Format milliseconds as seconds when under a minute, otherwise mm:ss.
 * Examples: "0s", "23s", "02:25"
 */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60

  if (minutes === 0) return `${seconds}s`

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

/**
 * Returns the assistant runtime to display for a message.
 *
 * Prefer the in-memory completed duration for the just-finished final assistant
 * response. After reload, fall back to the persisted user→assistant timestamp
 * delta when it looks like a single prompt run.
 */
export function getAssistantDurationMs(
  messages: ChatMessage[],
  index: number,
  completedDurationMs?: number | null
): number | null {
  const message = messages[index]
  if (message?.role !== 'assistant') return null

  if (index === messages.length - 1 && completedDurationMs != null) {
    return completedDurationMs
  }

  if (index <= 0) return null

  const prevMessage = messages[index - 1]
  if (prevMessage?.role !== 'user') return null

  const deltaSecs = message.timestamp - prevMessage.timestamp
  if (deltaSecs <= 0 || deltaSecs >= 3600) return null

  return deltaSecs * 1000
}

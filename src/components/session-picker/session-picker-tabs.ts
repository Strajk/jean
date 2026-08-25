import type { SessionPickerMode } from '@/store/ui-store'

// [strajk-fork] Finished leads because it's the notification center — the tab
// you most often open to triage. "History" is surfaced as "Recent"; the
// internal mode key stays `history` to avoid churn. Bookmarks is the RTS
// control-group roster (slots 1-9). See xx-session-surfaces.md and
// xx-session-bookmarks.md.
export const SESSION_PICKER_TAB_ORDER: SessionPickerMode[] = [
  'finished',
  'history',
  'saved',
  'bookmarks',
]

/** Wrap through Finished → Recent → Saved → Bookmarks. */
export function cycleSessionPickerMode(
  current: SessionPickerMode,
  direction: 'next' | 'previous'
): SessionPickerMode {
  const tabs = SESSION_PICKER_TAB_ORDER
  const idx = tabs.indexOf(current)
  const from = idx === -1 ? 0 : idx
  const delta = direction === 'next' ? 1 : -1
  return tabs[(from + delta + tabs.length) % tabs.length] ?? 'finished'
}

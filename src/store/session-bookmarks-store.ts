import { create } from 'zustand'
import { devtools } from 'zustand/middleware'

/**
 * Session bookmarks = RTS-style "control groups" for chat sessions.
 *
 * Assign the active session to a numbered slot with Option/Alt+<1-9>, then
 * jump straight back to it with Ctrl+<1-9> — RTS control-group muscle memory
 * (Ctrl+num recalls a saved group; Option+num assigns it).
 *
 * Persisted to localStorage (not the Tauri UIState backend) on purpose: this is
 * a self-contained, per-device convenience that should survive app restarts
 * within a workday, and keeping it client-side avoids touching Rust/backend
 * state for a fork customization (smaller upstream-sync conflict surface).
 */
const STORAGE_KEY = 'jean:session-bookmarks'

/** slot (1-9) -> session id */
type BookmarkMap = Record<number, string>

/** How long the second Option+<n> counts as "yes, replace this slot". */
export const BOOKMARK_OVERWRITE_CONFIRM_MS = 3000

export interface PendingBookmarkOverwrite {
  slot: number
  sessionId: string
  occupantId: string
  expiresAt: number
}

/**
 * Keyboard assign is easy to fat-finger. Occupied slots require a second
 * Option+<n> within a short window; empty slots and re-assigning the same
 * session still apply immediately. Context-menu assign bypasses this and
 * writes directly through `assignBookmark`.
 */
export function resolveBookmarkAssign(args: {
  slot: number
  sessionId: string
  occupantId: string | undefined
  pending: PendingBookmarkOverwrite | null
  now: number
}): 'assign' | 'confirm' {
  if (!args.occupantId || args.occupantId === args.sessionId) return 'assign'
  if (
    args.pending &&
    args.pending.slot === args.slot &&
    args.pending.sessionId === args.sessionId &&
    args.pending.expiresAt > args.now
  ) {
    return 'assign'
  }
  return 'confirm'
}

function loadFromStorage(): BookmarkMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const result: BookmarkMap = {}
    // Validate defensively — stored data could be stale/corrupt from an older
    // build, and a bad slot key would silently break recall otherwise.
    for (const [key, value] of Object.entries(parsed)) {
      const slot = Number(key)
      if (
        Number.isInteger(slot) &&
        slot >= 1 &&
        slot <= 9 &&
        typeof value === 'string'
      ) {
        result[slot] = value
      }
    }
    return result
  } catch {
    return {}
  }
}

function saveToStorage(map: BookmarkMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    // Ignore quota / unavailable storage — bookmarks are best-effort.
  }
}

interface SessionBookmarksState {
  bookmarks: BookmarkMap
  assignBookmark: (slot: number, sessionId: string) => void
  clearBookmark: (slot: number) => void
  getBookmark: (slot: number) => string | undefined
}

export const useSessionBookmarksStore = create<SessionBookmarksState>()(
  devtools(
    (set, get) => ({
      bookmarks: loadFromStorage(),
      assignBookmark: (slot, sessionId) =>
        set(
          state => {
            // Mutation guard: skip no-op updates so subscribers don't re-render.
            if (state.bookmarks[slot] === sessionId) return state
            // A session lives in at most one slot — assigning it to a new slot
            // moves it there (drops any prior slot). This keeps the sidebar
            // indicator's reverse lookup (session -> slot) unambiguous.
            const bookmarks: BookmarkMap = {}
            for (const [key, id] of Object.entries(state.bookmarks)) {
              if (id === sessionId) continue
              bookmarks[Number(key)] = id
            }
            bookmarks[slot] = sessionId
            saveToStorage(bookmarks)
            return { bookmarks }
          },
          false,
          'assignBookmark'
        ),
      clearBookmark: slot =>
        set(
          state => {
            if (!(slot in state.bookmarks)) return state
            // Rebuild without the slot (avoids dynamic `delete`, which the lint
            // rule forbids for perf/deopt reasons).
            const bookmarks: BookmarkMap = {}
            for (const [key, value] of Object.entries(state.bookmarks)) {
              if (Number(key) !== slot) bookmarks[Number(key)] = value
            }
            saveToStorage(bookmarks)
            return { bookmarks }
          },
          false,
          'clearBookmark'
        ),
      getBookmark: slot => get().bookmarks[slot],
    }),
    { name: 'SessionBookmarksStore' }
  )
)

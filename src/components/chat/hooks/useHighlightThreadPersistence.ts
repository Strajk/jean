// ============================================================================
// [STRAJK FORK] Persists highlight threads to disk so they survive app restart.
// Mount once near the app root (we mount it in MainApp).
// ============================================================================
//
// Why a Tauri backend file rather than Zustand `persist`/localStorage: this
// project's convention is to persist app state through the Rust backend (shared
// across native + web-access transports, one source of truth), not browser
// storage. The blob lives next to the per-thread NDJSON files under
// `<app data>/highlight-threads/threads.json`.
//
// Load runs once (module-level guard) and hydrates the store. Saves are
// debounced and fire on any change to the persisted slice (threads /
// threadByHighlight) — including streaming chunks, which gives us crash
// recovery for partial answers.

import { useEffect } from 'react'
import { invoke } from '@/lib/transport'
import { logger } from '@/lib/logger'
import {
  useHighlightThreadsStore,
  type PersistedHighlightThreads,
} from '@/store/highlight-threads-store'

// Guards against re-loading if the mounting component ever remounts, which
// would clobber freshly-created in-memory threads with stale disk state.
let didLoad = false
let didSubscribe = false

const SAVE_DEBOUNCE_MS = 800

export function useHighlightThreadPersistence(): void {
  useEffect(() => {
    if (!didLoad) {
      didLoad = true
      invoke<PersistedHighlightThreads>('load_highlight_threads')
        .then(data => {
          if (data && typeof data === 'object') {
            useHighlightThreadsStore.getState().hydrate({
              threads: data.threads ?? {},
              threadByHighlight: data.threadByHighlight ?? {},
            })
          }
        })
        .catch(error => {
          logger.warn('Failed to load highlight threads', { error })
        })
    }

    if (!didSubscribe) {
      didSubscribe = true
      let timer: ReturnType<typeof setTimeout> | null = null
      // Subscribe for the app lifetime (never torn down) so saves keep working
      // regardless of which view is mounted. The debounce coalesces the rapid
      // bursts of chunk updates during streaming into a single write.
      useHighlightThreadsStore.subscribe((state, prev) => {
        if (
          state.threads === prev.threads &&
          state.threadByHighlight === prev.threadByHighlight
        ) {
          return
        }
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => {
          const { threads, threadByHighlight } =
            useHighlightThreadsStore.getState()
          invoke('save_highlight_threads', {
            data: { threads, threadByHighlight },
          }).catch(error => {
            logger.warn('Failed to save highlight threads', { error })
          })
        }, SAVE_DEBOUNCE_MS)
      })
    }
  }, [])
}

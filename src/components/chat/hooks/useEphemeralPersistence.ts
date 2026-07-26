// ============================================================================
// [STRAJK FORK] Persists ephemeral runs to disk so they survive app restart.
// Mount once near the app root (we mount it in App, next to the highlight one).
// ============================================================================
//
// Mirrors `useHighlightThreadPersistence`: state is persisted through the Rust
// backend (shared across native + web-access transports, one source of truth)
// rather than browser storage. The blob lives at
// `<app data>/ephemeral-sessions/runs.json`.
//
// Load runs once (module-level guard) and hydrates the store. Saves are
// debounced and fire on any change to the persisted slice (`runs`).

import { useEffect } from 'react'
import { invoke } from '@/lib/transport'
import { logger } from '@/lib/logger'
import {
  useEphemeralStore,
  type PersistedEphemeralRuns,
} from '@/store/ephemeral-store'

// Guards against re-loading if the mounting component ever remounts, which
// would clobber freshly-created in-memory runs with stale disk state.
let didLoad = false
let didSubscribe = false

const SAVE_DEBOUNCE_MS = 800

export function useEphemeralPersistence(): void {
  useEffect(() => {
    if (!didLoad) {
      didLoad = true
      invoke<PersistedEphemeralRuns>('load_ephemeral_runs')
        .then(data => {
          if (data && typeof data === 'object') {
            useEphemeralStore.getState().hydrate({ runs: data.runs ?? {} })
          }
        })
        .catch(error => {
          logger.warn('Failed to load ephemeral runs', { error })
        })
    }

    if (!didSubscribe) {
      didSubscribe = true
      let timer: ReturnType<typeof setTimeout> | null = null
      // Subscribe for the app lifetime (never torn down) so saves keep working
      // regardless of which view is mounted. `dismissed` is transient, so we
      // only react to `runs` changes.
      useEphemeralStore.subscribe((state, prev) => {
        if (state.runs === prev.runs) return
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => {
          const { runs } = useEphemeralStore.getState()
          invoke('save_ephemeral_runs', { data: { runs } }).catch(error => {
            logger.warn('Failed to save ephemeral runs', { error })
          })
        }, SAVE_DEBOUNCE_MS)
      })
    }
  }, [])
}

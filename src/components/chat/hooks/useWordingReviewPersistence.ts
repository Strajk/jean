// ============================================================================
// [STRAJK FORK] Persist wording-review runs so they survive app restart.
// Mount once near the app root (next to the ephemeral persistence hook).
// ============================================================================

import { useEffect } from 'react'
import { invoke } from '@/lib/transport'
import { logger } from '@/lib/logger'
import {
  useWordingReviewStore,
  type PersistedWordingReviews,
} from '@/store/wording-review-store'

let didLoad = false
let didSubscribe = false

const SAVE_DEBOUNCE_MS = 800

export function useWordingReviewPersistence(): void {
  useEffect(() => {
    if (!didLoad) {
      didLoad = true
      invoke<PersistedWordingReviews>('load_wording_reviews')
        .then(data => {
          if (data && typeof data === 'object') {
            useWordingReviewStore.getState().hydrate({ runs: data.runs ?? {} })
          }
        })
        .catch(error => {
          logger.warn('Failed to load wording reviews', { error })
        })
    }

    if (!didSubscribe) {
      didSubscribe = true
      let timer: ReturnType<typeof setTimeout> | null = null
      useWordingReviewStore.subscribe((state, prev) => {
        if (state.runs === prev.runs) return
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => {
          const { runs } = useWordingReviewStore.getState()
          invoke('save_wording_reviews', { data: { runs } }).catch(error => {
            logger.warn('Failed to save wording reviews', { error })
          })
        }, SAVE_DEBOUNCE_MS)
      })
    }
  }, [])
}

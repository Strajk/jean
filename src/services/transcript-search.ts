// [strajk-fork] Full-text search across session transcripts.
// See .strajk/customizations/xx-transcript-search.md.
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { invoke } from '@/lib/transport'
import { logger } from '@/lib/logger'
import { useChatStore } from '@/store/chat-store'
import {
  mergeOverlayHitsIntoSearch,
  overlaySearchHits,
} from '@/lib/message-edit-overlay'

/** One matched excerpt from a session's transcript. */
export interface TranscriptSearchMatch {
  /** 'user' or 'assistant' — which side of the conversation the snippet is from. */
  role: string
  /** Whitespace-normalized excerpt around the match, ellipsized at both ends. */
  snippet: string
}

/** A session whose transcript matched the query, with a few snippets. */
export interface TranscriptSearchSessionResult {
  sessionId: string
  worktreeId: string
  sessionName: string
  matchCount: number
  matches: TranscriptSearchMatch[]
  updatedAt: number
}

/** Minimum query length before the backend bothers searching. */
export const MIN_TRANSCRIPT_QUERY_LEN = 2

/**
 * Search every session transcript for `query` (AND across whitespace-separated
 * terms). Debounce the `query` at the call site; this keeps previous results
 * visible while the next search runs so the list doesn't flicker.
 *
 * Archived sessions are excluded unless `includeArchived` is true.
 */
export function useTranscriptSearch(
  query: string,
  enabled: boolean,
  includeArchived = false
) {
  const editedMessages = useChatStore(state => state.editedMessages)
  const result = useQuery({
    queryKey: ['transcript-search', query, includeArchived],
    queryFn: async (): Promise<TranscriptSearchSessionResult[]> => {
      try {
        return await invoke<TranscriptSearchSessionResult[]>(
          'search_session_transcripts',
          { query, includeArchived }
        )
      } catch (error) {
        logger.error('Transcript search failed', { error, query })
        return []
      }
    },
    enabled: enabled && query.trim().length >= MIN_TRANSCRIPT_QUERY_LEN,
    placeholderData: keepPreviousData,
    staleTime: 1000 * 30,
    gcTime: 1000 * 60,
  })

  const data = useMemo(
    () =>
      mergeOverlayHitsIntoSearch(
        result.data ?? [],
        overlaySearchHits(editedMessages, query)
      ),
    [result.data, editedMessages, query]
  )

  return { ...result, data }
}

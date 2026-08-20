// [STRAJK FORK] Query hooks for scratchpad indicator dots and the global
// scratchpad browser.
//
// The Scratchpad panel itself owns the read/write of the active pad; this
// service lists pads for sidebar dots and the all-sessions/projects browser.

import { useQuery } from '@tanstack/react-query'
import { invoke } from '@/lib/transport'

export type ScratchpadScope = 'session' | 'project'

export interface ScratchpadListItem {
  scope: ScratchpadScope
  scopeId: string
  preview: string
  modifiedAt: number
}

export const scratchpadQueryKeys = {
  all: ['scratchpads'] as const,
  nonEmpty: (scope: ScratchpadScope) =>
    ['scratchpads', 'non-empty', scope] as const,
  list: ['scratchpads', 'list'] as const,
  content: (scope: ScratchpadScope, scopeId: string) =>
    ['scratchpads', 'content', scope, scopeId] as const,
}

/**
 * Returns the set of ids (session ids or project ids depending on scope)
 * whose scratchpad file has at least one non-whitespace character.
 *
 * Cached per-scope. Invalidated globally by the `cache:invalidate` event
 * with key `scratchpads` (emitted from the Rust write_scratchpad dispatch).
 */
export function useNonEmptyScratchpads(scope: ScratchpadScope) {
  return useQuery({
    queryKey: scratchpadQueryKeys.nonEmpty(scope),
    queryFn: async () => {
      const ids = await invoke<string[]>('list_non_empty_scratchpads', {
        scope,
      })
      return new Set(ids)
    },
    // Notes change rarely from outside the app, but cheap to refetch on
    // focus so a write from another window updates the dot.
    staleTime: 30_000,
  })
}

/**
 * Every non-empty session and project pad, newest first.
 * Loaded only while the browser is open.
 */
export function useScratchpadList(enabled = true) {
  return useQuery({
    queryKey: scratchpadQueryKeys.list,
    queryFn: () => invoke<ScratchpadListItem[]>('list_scratchpads'),
    enabled,
    staleTime: 15_000,
  })
}

/** Full markdown for the pad currently selected in the browser preview. */
export function useScratchpadContent(
  scope: ScratchpadScope | null,
  scopeId: string | null,
  enabled = true
) {
  return useQuery({
    queryKey:
      scope && scopeId
        ? scratchpadQueryKeys.content(scope, scopeId)
        : [...scratchpadQueryKeys.all, 'content', 'idle'],
    queryFn: () =>
      invoke<string>('read_scratchpad', { scope, scopeId }),
    enabled: enabled && !!scope && !!scopeId,
    staleTime: 10_000,
  })
}

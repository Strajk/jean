import { useCallback, useEffect, useState } from 'react'
import type { ToolCall } from '@/types/chat'
import type { StackableItem } from './tool-call-utils'

const rememberedExpansionById = new Map<string, boolean>()

function hashString(value: string): string {
  let hash = 0
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0
  }
  return Math.abs(hash).toString(36)
}

export function getToolCallExpansionId(toolCall: ToolCall): string {
  return `tool:${toolCall.id}`
}

export function getThinkingExpansionId(thinking: string): string {
  return `thinking:${hashString(thinking)}`
}

function getStackableExpansionId(item: StackableItem | undefined): string {
  if (!item) return 'stacked:empty'
  if (item.type === 'tool') return getToolCallExpansionId(item.tool)
  return getThinkingExpansionId(item.thinking)
}

export function getStackedGroupExpansionId(items: StackableItem[]): string {
  // Key the group to its first item so expanding one tool keeps the new stacked
  // group open when more consecutive tool calls/thinking blocks stream in.
  return getStackableExpansionId(items[0])
}

export function getToolCallsDisplayExpansionId(
  sessionId: string,
  toolCalls: ToolCall[]
): string {
  const firstTool = toolCalls[0]
  return firstTool ? getToolCallExpansionId(firstTool) : `tools:${sessionId}`
}

export function useRememberedToolCallExpansion(
  expansionId: string,
  defaultOpen: boolean
): [boolean, (nextOpen: boolean | ((previous: boolean) => boolean)) => void] {
  const [isOpen, setIsOpenState] = useState(
    () => rememberedExpansionById.get(expansionId) ?? defaultOpen
  )

  useEffect(() => {
    const nextOpen = rememberedExpansionById.get(expansionId) ?? defaultOpen
    setIsOpenState(previous => (previous === nextOpen ? previous : nextOpen))
  }, [defaultOpen, expansionId])

  const setIsOpen = useCallback(
    (nextOpen: boolean | ((previous: boolean) => boolean)) => {
      setIsOpenState(previous => {
        const resolvedOpen =
          typeof nextOpen === 'function' ? nextOpen(previous) : nextOpen
        rememberedExpansionById.set(expansionId, resolvedOpen)
        return previous === resolvedOpen ? previous : resolvedOpen
      })
    },
    [expansionId]
  )

  return [isOpen, setIsOpen]
}

export function resetToolCallExpansionStateForTests() {
  rememberedExpansionById.clear()
}

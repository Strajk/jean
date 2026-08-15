import { memo, useState } from 'react'
import { Brain, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Markdown } from '@/components/ui/markdown'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { usePreferences } from '@/services/preferences'
import type { ThinkingLevel } from '@/types/chat'
import { TOOL_CALL_ROW_CLASS, toolCallBoxClass } from './ToolCallInline'

interface ThinkingBlockProps {
  /** The thinking content to display */
  thinking: string
  /** Whether this is during streaming (affects animation) */
  isStreaming?: boolean
  /** The current thinking level (ultrathink doesn't animate) */
  thinkingLevel?: ThinkingLevel
}

/**
 * Collapsible thinking block that shows Claude's extended thinking.
 * Memoized to prevent re-renders when parent state changes.
 *
 * Fork customization: in ungrouped mode the collapsed row drops the box and
 * picks up `.timeline-tool-flat` so it packs with adjacent tool rows instead
 * of sitting in a heavier bordered card. The box returns on expand.
 */
export const ThinkingBlock = memo(function ThinkingBlock({
  thinking,
  isStreaming = false,
}: ThinkingBlockProps) {
  const { data: preferences } = usePreferences()
  const [isOpen, setIsOpen] = useState(false)
  const flatWhenCollapsed = !(preferences?.group_tool_calls_enabled ?? true)

  return (
    <Collapsible
      open={isOpen}
      onOpenChange={setIsOpen}
      className={cn(
        'min-w-0',
        // Same CSS hook as ToolCallInline: shrink collapsed rows and tighten
        // the gap between adjacent borderless timeline items.
        flatWhenCollapsed && 'timeline-tool-flat'
      )}
    >
      <div className={toolCallBoxClass(isOpen, flatWhenCollapsed)}>
        <CollapsibleTrigger
          className={cn(
            TOOL_CALL_ROW_CLASS,
            'hover:text-foreground transition-colors'
          )}
        >
          <Brain className="h-3.5 w-3.5 shrink-0 text-purple-500" />
          <span>Thinking...</span>
          <ChevronRight
            className={cn(
              'ml-auto h-3.5 w-3.5 shrink-0 transition-transform duration-200',
              isOpen && 'rotate-90'
            )}
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="border-t border-border/50 px-3 py-2 select-text cursor-text">
            <div className="pl-4 border-l-2 border-purple-500/30 text-sm text-muted-foreground">
              <Markdown streaming={isStreaming} variant="tool-call">
                {thinking}
              </Markdown>
            </div>
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  )
})

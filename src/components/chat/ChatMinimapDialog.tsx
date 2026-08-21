// [strajk-fork] Ad-hoc conversation minimap. See xx-chat-minimap.md.
//
// Overlay over the current session: one row per user prompt, with the trimmed
// assistant reply underneath, so you can scan the whole conversation and jump
// to a prompt. Reuses the trail's landmark list and the message-list scroll
// primitive — no extra persisted state. Find-in-list highlights matches in
// place; it does not filter or reorder (this is a timeline, not a palette).
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { SearchIcon } from 'lucide-react'
import { useUIStore } from '@/store/ui-store'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Command,
  CommandEmpty,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { DISMISS_TRANSIENT_UI_EVENT } from '@/lib/dismiss-transient-ui'
import { cn } from '@/lib/utils'
import {
  isPlaceholderAssistantPreview,
  TOGGLE_CHAT_MINIMAP_EVENT,
  type NavNode,
} from './chat-nav-utils'

function turnValue(index: number): string {
  return `turn-${index}`
}

function parseTurnValue(value: string): number | null {
  const match = /^turn-(\d+)$/.exec(value)
  if (!match?.[1]) return null
  return Number(match[1])
}

function queryTerms(query: string): string[] {
  return query
    .trim()
    .split(/\s+/)
    .filter(term => term.length > 0)
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Literal, case-insensitive highlights. Does not filter or reorder. */
function HighlightTerms({
  text,
  terms,
}: {
  text: string
  terms: string[]
}): ReactNode {
  if (terms.length === 0) return text
  const pattern = terms
    .slice()
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|')
  const parts = text.split(new RegExp(`(${pattern})`, 'ig'))
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <mark
            key={i}
            className="rounded-[2px] bg-yellow-400/40 text-inherit dark:bg-yellow-400/30"
          >
            {part}
          </mark>
        ) : (
          part
        )
      )}
    </>
  )
}

interface ChatMinimapDialogProps {
  nodes: NavNode[]
  /** Source index of the prompt currently in view (trail's active landmark). */
  activeIndex: number
  onJump: (index: number) => void
  /** True when this dialog belongs to the session modal / detached surface. */
  isModal?: boolean
}

export function ChatMinimapDialog({
  nodes,
  activeIndex,
  onJump,
  isModal = false,
}: ChatMinimapDialogProps) {
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState('')
  const [query, setQuery] = useState('')
  const nodesRef = useRef(nodes)
  const activeIndexRef = useRef(activeIndex)
  const openRef = useRef(open)

  useEffect(() => {
    nodesRef.current = nodes
    activeIndexRef.current = activeIndex
  }, [nodes, activeIndex])

  useEffect(() => {
    openRef.current = open
  }, [open])

  const terms = useMemo(() => queryTerms(query), [query])

  const openDialog = useCallback(() => {
    const current = nodesRef.current.find(
      node => node.index === activeIndexRef.current
    )
    setSelected(current ? turnValue(current.index) : '')
    setQuery('')
    setOpen(true)
  }, [])

  const closeDialog = useCallback(() => {
    setOpen(false)
    setQuery('')
  }, [])

  useEffect(() => {
    const handler = () => {
      // Background ChatWindow behind the session modal must not also open.
      if (!isModal && useUIStore.getState().sessionChatModalOpen) return
      if (openRef.current) closeDialog()
      else openDialog()
    }
    window.addEventListener(TOGGLE_CHAT_MINIMAP_EVENT, handler)
    return () => window.removeEventListener(TOGGLE_CHAT_MINIMAP_EVENT, handler)
  }, [isModal, openDialog, closeDialog])

  useEffect(() => {
    const handler = () => closeDialog()
    window.addEventListener(DISMISS_TRANSIENT_UI_EVENT, handler)
    return () => window.removeEventListener(DISMISS_TRANSIENT_UI_EVENT, handler)
  }, [closeDialog])

  const handleSelect = useCallback(
    (value: string) => {
      const index = parseTurnValue(value)
      if (index == null) return
      onJump(index)
      closeDialog()
    },
    [onJump, closeDialog]
  )

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (next) openDialog()
        else closeDialog()
      }}
    >
      <DialogContent
        className="top-4 translate-y-0 overflow-hidden p-0 sm:top-[10%] sm:max-w-2xl sm:translate-y-0 [&>[data-slot=dialog-close]]:top-2.5 [&_[cmdk-item]]:rounded-none [&_[cmdk-item]]:py-2"
        aria-describedby={undefined}
      >
        <DialogTitle className="sr-only">Conversation minimap</DialogTitle>
        <DialogDescription className="sr-only">
          Scan trimmed prompts and replies, then jump to a user message
        </DialogDescription>
        <Command
          shouldFilter={false}
          value={selected}
          onValueChange={setSelected}
          className="[&_[cmdk-item]]:rounded-none [&_[cmdk-item]]:px-3 [&_[cmdk-item]]:py-2"
        >
          <div
            data-slot="command-input-wrapper"
            className="flex h-9 items-center gap-2 border-b px-3 pr-10"
          >
            <SearchIcon className="size-4 shrink-0 opacity-50" />
            <input
              value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                // Keep cmdk from treating typing as a filter/typeahead. Arrows
                // still move the list; Enter jumps the highlighted row.
                if (event.key === 'Escape') return
                if (event.key === 'Enter') {
                  event.preventDefault()
                  event.stopPropagation()
                  if (selected) handleSelect(selected)
                  return
                }
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  return
                }
                event.stopPropagation()
              }}
              placeholder="Highlight matches…"
              aria-label="Highlight matches"
              className="placeholder:text-muted-foreground flex h-10 w-full bg-transparent py-3 text-sm outline-hidden"
            />
          </div>
          <CommandList className="max-h-[70vh]">
            <CommandEmpty>No messages in this conversation.</CommandEmpty>
            {nodes.map(node => {
              const isActive = node.index === activeIndex
              const placeholder = isPlaceholderAssistantPreview(
                node.assistantPreview
              )
              return (
                <CommandItem
                  key={node.id}
                  value={turnValue(node.index)}
                  aria-current={isActive ? 'true' : undefined}
                  className={cn(
                    'items-start rounded-none',
                    isActive && 'border-l-2 border-primary'
                  )}
                  onSelect={handleSelect}
                >
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-1 font-medium">
                      <HighlightTerms
                        text={node.userPreview || '(empty prompt)'}
                        terms={terms}
                      />
                    </div>
                    {node.assistantPreview ? (
                      <div
                        className={cn(
                          'mt-0.5 line-clamp-2 whitespace-pre-line text-xs text-muted-foreground',
                          placeholder && 'italic'
                        )}
                      >
                        <HighlightTerms
                          text={node.assistantPreview}
                          terms={terms}
                        />
                      </div>
                    ) : null}
                  </div>
                </CommandItem>
              )
            })}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

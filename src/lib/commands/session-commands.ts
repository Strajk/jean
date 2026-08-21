import { Link2, ListTree, Share2, StickyNote } from 'lucide-react'
import { toast } from 'sonner'
import type { AppCommand } from './types'
import { useUIStore } from '@/store/ui-store'
import { useChatStore } from '@/store/chat-store'
import { TOGGLE_CHAT_MINIMAP_EVENT } from '@/components/chat/chat-nav-utils'

export const sessionCommands: AppCommand[] = [
  {
    id: 'session.share-transcript',
    label: 'Share transcript',
    description: 'Copy a read-only live link for colleagues (not web access)',
    icon: Share2,
    group: 'sessions',
    keywords: ['share', 'transcript', 'link', 'colleague', 'funnel', 'live'],
    execute: () => {
      const { activeWorktreeId, activeSessionIds } = useChatStore.getState()
      const sessionId = activeWorktreeId
        ? (activeSessionIds[activeWorktreeId] ?? null)
        : null
      if (!sessionId) {
        toast.error('Open a session first')
        return
      }
      useUIStore.getState().setShareTranscriptSessionId(sessionId)
    },
  },
  {
    id: 'session.chat-minimap.open',
    label: 'Conversation minimap',
    description:
      'Scan trimmed prompts and replies, then jump to a user message',
    icon: ListTree,
    group: 'sessions',
    shortcut: 'mod+alt+o',
    keywords: [
      'minimap',
      'overview',
      'outline',
      'conversation',
      'messages',
      'jump',
      'scroll',
    ],
    execute: () => {
      window.dispatchEvent(new CustomEvent(TOGGLE_CHAT_MINIMAP_EVENT))
    },
  },
  {
    id: 'session.references.toggle',
    label: 'Toggle session references',
    description: 'List http(s) links mentioned in the current session',
    icon: Link2,
    group: 'sessions',
    shortcut: 'mod+shift+l',
    keywords: [
      'references',
      'links',
      'urls',
      'session',
      'slack',
      'merge request',
      'mr',
      'docs',
    ],
    execute: () => {
      useUIStore.getState().toggleReferencesPanel()
    },
  },
  {
    id: 'session.scratchpads.browse',
    label: 'Browse scratchpads',
    description: 'View notes from every session and project',
    icon: StickyNote,
    group: 'sessions',
    shortcut: 'mod+shift+alt+j',
    keywords: [
      'scratchpad',
      'scratchpads',
      'notes',
      'markdown',
      'global',
      'all',
    ],
    execute: () => {
      useUIStore.getState().setScratchpadBrowserOpen(true)
    },
  },
]

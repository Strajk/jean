import { Link2, Share2 } from 'lucide-react'
import { toast } from 'sonner'
import type { AppCommand } from './types'
import { useUIStore } from '@/store/ui-store'
import { useChatStore } from '@/store/chat-store'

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
]

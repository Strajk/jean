import { Link2 } from 'lucide-react'
import type { AppCommand } from './types'
import { useUIStore } from '@/store/ui-store'

export const sessionCommands: AppCommand[] = [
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

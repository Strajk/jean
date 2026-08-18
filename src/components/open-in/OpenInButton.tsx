import { useCallback } from 'react'
import {
  Code,
  Terminal,
  FolderOpen,
  Github,
  ChevronDown,
  Settings,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import {
  useOpenWorktreeInEditor,
  useOpenWorktreeInTerminal,
  useOpenWorktreeInFinder,
  useOpenBranchOnGitHub,
} from '@/services/projects'
import { usePreferences } from '@/services/preferences'
import {
  getOpenInDefaultLabel,
  getEditorLabel,
  getTerminalLabel,
} from '@/types/preferences'
import { canOpenInEditor, canOpenNativeApps } from '@/lib/environment'
import { useUIStore } from '@/store/ui-store'

const OPEN_IN_ICONS = {
  editor: Code,
  terminal: Terminal,
  finder: FolderOpen,
  github: Github,
} as const

interface OpenInButtonProps {
  worktreePath: string
  branch?: string | null
  className?: string
}

export function OpenInButton({
  worktreePath,
  branch,
  className,
}: OpenInButtonProps) {
  const { data: preferences } = usePreferences()
  const openPreferencesPane = useUIStore(state => state.openPreferencesPane)
  const openInEditor = useOpenWorktreeInEditor()
  const openInTerminal = useOpenWorktreeInTerminal()
  const openInFinder = useOpenWorktreeInFinder()
  const openOnGitHub = useOpenBranchOnGitHub()

  const canNative = canOpenNativeApps()
  const canEditor = canOpenInEditor()

  const openAction = useCallback(
    (target: string) => {
      switch (target) {
        case 'terminal':
          openInTerminal.mutate({
            worktreePath,
            terminal: preferences?.terminal,
          })
          break
        case 'terminal-secondary':
          if (preferences?.terminal_secondary) {
            openInTerminal.mutate({
              worktreePath,
              terminal: preferences.terminal_secondary,
            })
          }
          break
        case 'editor-secondary':
          if (preferences?.editor_secondary) {
            openInEditor.mutate({
              worktreePath,
              editor: preferences.editor_secondary,
            })
          }
          break
        case 'finder':
          openInFinder.mutate(worktreePath)
          break
        case 'github':
          if (branch) openOnGitHub.mutate({ repoPath: worktreePath, branch })
          else
            openInEditor.mutate({ worktreePath, editor: preferences?.editor })
          break
        default:
          openInEditor.mutate({ worktreePath, editor: preferences?.editor })
      }
    },
    [
      openInEditor,
      openInTerminal,
      openInFinder,
      openOnGitHub,
      worktreePath,
      branch,
      preferences?.editor,
      preferences?.editor_secondary,
      preferences?.terminal,
      preferences?.terminal_secondary,
    ]
  )

  // Prefer the user's default when that target is available on this host.
  const preferred = preferences?.open_in ?? 'editor'
  const effectiveDefault =
    preferred === 'editor' && canEditor
      ? 'editor'
      : (preferred === 'terminal' || preferred === 'finder') && canNative
        ? preferred
        : preferred === 'github' && branch
          ? 'github'
          : canEditor
            ? 'editor'
            : branch
              ? 'github'
              : 'editor'

  const defaultLabel = getOpenInDefaultLabel(
    effectiveDefault,
    preferences?.editor,
    preferences?.terminal
  )
  const DefaultIcon = OPEN_IN_ICONS[effectiveDefault] ?? Code

  if (!canEditor && !canNative) return null

  return (
    <div className={`hidden items-center sm:inline-flex ${className ?? ''}`}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-muted-foreground hover:text-foreground"
            aria-label={`Open in ${defaultLabel}`}
            onClick={() => openAction(effectiveDefault)}
          >
            <DefaultIcon className="h-3.5 w-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Open in {defaultLabel}</TooltipContent>
      </Tooltip>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-4 text-muted-foreground hover:text-foreground"
            aria-label="More Open in options"
          >
            <ChevronDown className="h-3 w-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {canEditor && (
            <DropdownMenuItem onSelect={() => openAction('editor')}>
              <Code className="h-4 w-4" />
              {getOpenInDefaultLabel(
                'editor',
                preferences?.editor,
                preferences?.terminal
              )}
            </DropdownMenuItem>
          )}
          {canEditor && preferences?.editor_secondary && (
            <DropdownMenuItem onSelect={() => openAction('editor-secondary')}>
              <Code className="h-4 w-4" />
              {getEditorLabel(preferences.editor_secondary)}
            </DropdownMenuItem>
          )}
          {canNative && (
            <DropdownMenuItem onSelect={() => openAction('terminal')}>
              <Terminal className="h-4 w-4" />
              {getOpenInDefaultLabel(
                'terminal',
                preferences?.editor,
                preferences?.terminal
              )}
            </DropdownMenuItem>
          )}
          {canNative && preferences?.terminal_secondary && (
            <DropdownMenuItem onSelect={() => openAction('terminal-secondary')}>
              <Terminal className="h-4 w-4" />
              {getTerminalLabel(preferences.terminal_secondary)}
            </DropdownMenuItem>
          )}
          {canNative && (
            <DropdownMenuItem onSelect={() => openAction('finder')}>
              <FolderOpen className="h-4 w-4" />
              Finder
            </DropdownMenuItem>
          )}
          {branch && (
            <DropdownMenuItem onSelect={() => openAction('github')}>
              <Github className="h-4 w-4" />
              GitHub
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => openPreferencesPane('general')}>
            <Settings className="h-4 w-4" />
            Change default...
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

import { toast } from 'sonner'
import { canOpenInEditor } from '@/lib/environment'
import { queryClient } from '@/lib/query-client'
import { invoke } from '@/lib/transport'
import { preferencesQueryKeys } from '@/services/preferences'
import { projectsQueryKeys } from '@/services/projects'
import { useProjectsStore } from '@/store/projects-store'
import type { AppPreferences } from '@/types/preferences'
import type { Project } from '@/types/projects'

export interface ProjectCronDefinition {
  path: string
  relativePath: string
  line?: number
  cronId?: string
}

const DEFAULT_CRON_NAME_PREFIX = 'Cron: '

/** Cron id stored on the session, or inferred from the default `Cron: {id}` title. */
export function inferCronId(input: {
  cron_id?: string
  source?: string
  name?: string
}): string | undefined {
  const stored = input.cron_id?.trim()
  if (stored) return stored
  if (input.source !== 'cron') return undefined
  const name = input.name?.trim() ?? ''
  if (!name.startsWith(DEFAULT_CRON_NAME_PREFIX)) return undefined
  const id = name.slice(DEFAULT_CRON_NAME_PREFIX.length).trim()
  return id || undefined
}

export function cronSourceTitle(input: {
  cron_id?: string
  source?: string
  name?: string
}): string {
  const cronId = inferCronId(input)
  if (cronId) return `Created by project cron \`${cronId}\``
  if (input.source === 'cron') return 'Created by project cron'
  return ''
}

export function resolveActiveProjectPath(
  explicit?: string
): string | undefined {
  const fromArg = explicit?.trim()
  if (fromArg) return fromArg
  const projectId = useProjectsStore.getState().selectedProjectId
  if (!projectId) return undefined
  const projects = queryClient.getQueryData<Project[]>(projectsQueryKeys.list())
  return projects?.find(project => project.id === projectId)?.path
}

/**
 * Open `.agents/crons.yaml` (or `.yml`) at the named entry. Line is resolved
 * live so later edits still land on the current definition.
 */
export async function openProjectCronDefinition(options: {
  projectPath?: string
  cronId?: string
  source?: string
  sessionName?: string
}): Promise<void> {
  if (!canOpenInEditor()) {
    toast.error('Opening the cron definition needs the desktop editor')
    return
  }
  const projectPath = resolveActiveProjectPath(options.projectPath)
  if (!projectPath) {
    toast.error('No project path to open the cron definition from')
    return
  }
  const cronId = inferCronId({
    cron_id: options.cronId,
    source: options.source ?? 'cron',
    name: options.sessionName,
  })
  try {
    const definition = await invoke<ProjectCronDefinition>(
      'resolve_project_cron_definition',
      { projectPath, cronId }
    )
    const prefs = queryClient.getQueryData<AppPreferences>(
      preferencesQueryKeys.preferences()
    )
    await invoke('open_file_in_default_app', {
      path: definition.path,
      editor: prefs?.editor,
      line: definition.line,
    })
  } catch (error) {
    toast.error('Could not open cron definition', {
      description: error instanceof Error ? error.message : String(error),
    })
  }
}

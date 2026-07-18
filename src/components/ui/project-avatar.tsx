import { useState } from 'react'
import { useAppDataDir } from '@/services/projects'
import { convertFileSrc, convertProjectFileSrc } from '@/lib/transport'
import { cn } from '@/lib/utils'
import type { Project } from '@/types/projects'

interface ProjectAvatarProps {
  project: Project | undefined
  /** Square size in pixels (default 16 to match compact list rows) */
  size?: number
  className?: string
}

/**
 * Renders a project's icon: user-set `avatar_path` (relative to app data dir),
 * else auto-detected `default_avatar_path` (absolute in the project dir), else a
 * letter-avatar fallback. Extracted so every session/project surface renders the
 * same icon — this logic was previously copy-pasted across ProjectTreeItem,
 * WelcomeProjectGrid, GeneralPane and CommandPalette.
 */
export function ProjectAvatar({
  project,
  size = 16,
  className,
}: ProjectAvatarProps): React.ReactElement {
  const { data: appDataDir } = useAppDataDir()

  const avatarKey = project?.avatar_path ?? project?.default_avatar_path ?? null
  // Reset the error state whenever the avatar source changes.
  const [imgErrorKey, setImgErrorKey] = useState<string | null>(null)
  const imgError = imgErrorKey === avatarKey

  const avatarUrl =
    project?.avatar_path && appDataDir && !imgError
      ? convertFileSrc(`${appDataDir}/${project.avatar_path}`)
      : project?.default_avatar_path && !imgError
        ? convertProjectFileSrc(project.default_avatar_path)
        : null

  const style = { width: size, height: size }

  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={project?.name ?? ''}
        style={style}
        className={cn('shrink-0 rounded object-cover', className)}
        onError={() => setImgErrorKey(avatarKey)}
      />
    )
  }

  return (
    <div
      style={style}
      className={cn(
        'flex shrink-0 items-center justify-center rounded bg-muted-foreground/20',
        className
      )}
    >
      <span className="text-[10px] font-medium uppercase leading-none">
        {project?.name?.[0]?.toUpperCase() ?? '?'}
      </span>
    </div>
  )
}

/**
 * Hydrate + persist Pierre FileDiff edits in the uncommitted git view.
 *
 * Patch-parsed diffs are partial (3 lines of context). Pierre can only edit the
 * full working-tree file after `loadDiffFiles` supplies HEAD + disk contents.
 * Saving writes the new-file side via `write_file_content`.
 */
import type {
  FileContents,
  FileDiffContentsLoader,
  FileDiffLoadedFiles,
  FileDiffMetadata,
} from '@pierre/diffs'
import { invoke } from '@/lib/transport'
import { joinPaths } from '@/lib/path-utils'
import { readGitFile } from '@/services/git-status'

export function assertWorktreeRelativePath(relativePath: string): void {
  const trimmed = relativePath.trim()
  if (!trimmed) {
    throw new Error('File path is empty')
  }
  if (trimmed.includes('\0')) {
    throw new Error('Invalid file path')
  }

  const normalized = trimmed.replace(/\\/g, '/')
  if (
    normalized.startsWith('/') ||
    /^[a-zA-Z]:/.test(trimmed) ||
    normalized.split('/').includes('..')
  ) {
    throw new Error('File path must be relative to the repository')
  }
}

export function worktreeFilePath(
  worktreePath: string,
  relativePath: string
): string {
  assertWorktreeRelativePath(relativePath)
  return joinPaths(worktreePath, relativePath)
}

export function canEditUncommittedDiffFile(
  fileDiff: Pick<FileDiffMetadata, 'type'>,
  backendFile?: { is_binary?: boolean }
): boolean {
  if (backendFile?.is_binary) return false
  if (fileDiff.type === 'deleted') return false
  return true
}

/** Pierre only hydrates these types via loadDiffFiles (`canHydrateDiff`). */
export function needsDiffHydration(type: FileDiffMetadata['type']): boolean {
  return (
    type === 'change' || type === 'rename-changed' || type === 'rename-pure'
  )
}

export function isFileNotFoundError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /file not found/i.test(message)
}

function toFileContents(
  name: string,
  contents: string,
  side: 'head' | 'worktree'
): FileContents {
  return {
    name,
    contents,
    cacheKey: `${side}:${name}`,
  }
}

async function readWorkingTreeFile(diskPath: string): Promise<string> {
  return invoke<string>('read_file_content', { path: diskPath })
}

export async function loadUncommittedDiffFiles(
  worktreePath: string,
  fileDiff: FileDiffMetadata
): Promise<FileDiffLoadedFiles> {
  const newPath = fileDiff.name || fileDiff.prevName
  if (!newPath) {
    throw new Error('Diff file is missing a path')
  }
  assertWorktreeRelativePath(newPath)

  const oldPath = fileDiff.prevName || newPath
  assertWorktreeRelativePath(oldPath)

  const diskPath = joinPaths(worktreePath, newPath)
  const [oldContent, newResult] = await Promise.all([
    readGitFile(worktreePath, oldPath, 'HEAD'),
    readWorkingTreeFile(diskPath).then(
      contents => ({ ok: true as const, contents }),
      error => ({ ok: false as const, error })
    ),
  ])

  if (!newResult.ok) {
    if (isFileNotFoundError(newResult.error)) {
      throw new Error(`Working tree file is missing: ${newPath}`)
    }
    throw newResult.error instanceof Error
      ? newResult.error
      : new Error(String(newResult.error))
  }

  const newContent = newResult.contents

  if (oldContent === null) {
    return {
      oldFile: null,
      newFile: toFileContents(newPath, newContent, 'worktree'),
    }
  }

  return {
    oldFile: toFileContents(oldPath, oldContent, 'head'),
    newFile: toFileContents(newPath, newContent, 'worktree'),
  }
}

export function createUncommittedDiffFilesLoader(
  worktreePath: string
): FileDiffContentsLoader {
  return fileDiff => loadUncommittedDiffFiles(worktreePath, fileDiff)
}

export async function saveUncommittedDiffFile(
  worktreePath: string,
  relativePath: string,
  content: string
): Promise<void> {
  const path = worktreeFilePath(worktreePath, relativePath)
  await invoke('write_file_content', { path, content })
}

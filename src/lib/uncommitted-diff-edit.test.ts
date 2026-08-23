import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FileDiffMetadata } from '@pierre/diffs'
import {
  assertWorktreeRelativePath,
  canEditUncommittedDiffFile,
  createUncommittedDiffFilesLoader,
  needsDiffHydration,
  saveUncommittedDiffFile,
  worktreeFilePath,
} from './uncommitted-diff-edit'

vi.mock('@/lib/transport', () => ({
  invoke: vi.fn(),
}))

vi.mock('@/services/git-status', () => ({
  readGitFile: vi.fn(),
}))

import { invoke } from '@/lib/transport'
import { readGitFile } from '@/services/git-status'

const invokeMock = vi.mocked(invoke)
const readGitFileMock = vi.mocked(readGitFile)

function fileDiff(
  overrides: Partial<FileDiffMetadata> & Pick<FileDiffMetadata, 'name' | 'type'>
): FileDiffMetadata {
  return {
    hunks: [],
    splitLineCount: 0,
    unifiedLineCount: 0,
    isPartial: true,
    deletionLines: [],
    additionLines: [],
    ...overrides,
  }
}

describe('assertWorktreeRelativePath', () => {
  it('accepts repo-relative paths', () => {
    expect(() => assertWorktreeRelativePath('src/main.rs')).not.toThrow()
    expect(() =>
      assertWorktreeRelativePath('file with spaces.txt')
    ).not.toThrow()
  })

  it('rejects empty, absolute, and parent paths', () => {
    expect(() => assertWorktreeRelativePath('')).toThrow(/empty/)
    expect(() => assertWorktreeRelativePath('../secret')).toThrow(/relative/)
    expect(() => assertWorktreeRelativePath('foo/../../etc/passwd')).toThrow(
      /relative/
    )
    expect(() => assertWorktreeRelativePath('/etc/passwd')).toThrow(/relative/)
    expect(() => assertWorktreeRelativePath('C:/Windows/notepad.exe')).toThrow(
      /relative/
    )
  })
})

describe('worktreeFilePath', () => {
  it('joins the worktree root with a relative path', () => {
    expect(worktreeFilePath('/tmp/repo', 'src/main.rs')).toBe(
      '/tmp/repo/src/main.rs'
    )
  })

  it('does not join escaped paths', () => {
    expect(() => worktreeFilePath('/tmp/repo', '../outside.ts')).toThrow(
      /relative/
    )
  })
})

describe('canEditUncommittedDiffFile', () => {
  it('allows modified and new files', () => {
    expect(canEditUncommittedDiffFile({ type: 'change' })).toBe(true)
    expect(canEditUncommittedDiffFile({ type: 'new' })).toBe(true)
    expect(canEditUncommittedDiffFile({ type: 'rename-changed' })).toBe(true)
  })

  it('blocks deleted and binary files', () => {
    expect(canEditUncommittedDiffFile({ type: 'deleted' })).toBe(false)
    expect(
      canEditUncommittedDiffFile({ type: 'change' }, { is_binary: true })
    ).toBe(false)
  })
})

describe('needsDiffHydration', () => {
  it('matches Pierre hydrate types', () => {
    expect(needsDiffHydration('change')).toBe(true)
    expect(needsDiffHydration('rename-changed')).toBe(true)
    expect(needsDiffHydration('rename-pure')).toBe(true)
    expect(needsDiffHydration('new')).toBe(false)
    expect(needsDiffHydration('deleted')).toBe(false)
  })
})

describe('loadUncommittedDiffFiles', () => {
  beforeEach(() => {
    invokeMock.mockReset()
    readGitFileMock.mockReset()
  })

  it('returns both sides for a modified file', async () => {
    readGitFileMock.mockResolvedValueOnce('old\n')
    invokeMock.mockResolvedValueOnce('new\n')

    const loader = createUncommittedDiffFilesLoader('/tmp/repo')
    const loaded = await loader(fileDiff({ name: 'src/a.ts', type: 'change' }))

    expect(readGitFileMock).toHaveBeenCalledWith(
      '/tmp/repo',
      'src/a.ts',
      'HEAD'
    )
    expect(invokeMock).toHaveBeenCalledWith('read_file_content', {
      path: '/tmp/repo/src/a.ts',
    })
    expect(loaded).toEqual({
      oldFile: {
        name: 'src/a.ts',
        contents: 'old\n',
        cacheKey: 'head:src/a.ts',
      },
      newFile: {
        name: 'src/a.ts',
        contents: 'new\n',
        cacheKey: 'worktree:src/a.ts',
      },
    })
  })

  it('treats a missing HEAD path as a new file', async () => {
    readGitFileMock.mockResolvedValueOnce(null)
    invokeMock.mockResolvedValueOnce('brand new\n')

    const loader = createUncommittedDiffFilesLoader('/tmp/repo')
    const loaded = await loader(fileDiff({ name: 'added.ts', type: 'new' }))

    expect(loaded).toEqual({
      oldFile: null,
      newFile: {
        name: 'added.ts',
        contents: 'brand new\n',
        cacheKey: 'worktree:added.ts',
      },
    })
  })

  it('rejects when the working-tree read fails', async () => {
    readGitFileMock.mockResolvedValueOnce('old\n')
    invokeMock.mockRejectedValueOnce(new Error('File too large: 99 bytes'))

    const loader = createUncommittedDiffFilesLoader('/tmp/repo')
    await expect(
      loader(fileDiff({ name: 'src/a.ts', type: 'change' }))
    ).rejects.toThrow(/too large/i)
  })

  it('rejects when the working-tree file is missing', async () => {
    readGitFileMock.mockResolvedValueOnce('old\n')
    invokeMock.mockRejectedValueOnce(
      new Error('File not found: /tmp/repo/src/a.ts')
    )

    const loader = createUncommittedDiffFilesLoader('/tmp/repo')
    await expect(
      loader(fileDiff({ name: 'src/a.ts', type: 'change' }))
    ).rejects.toThrow(/missing/i)
  })

  it('reads HEAD from the old path on renames', async () => {
    readGitFileMock.mockResolvedValueOnce('before\n')
    invokeMock.mockResolvedValueOnce('after\n')

    const loader = createUncommittedDiffFilesLoader('/tmp/repo')
    await loader(
      fileDiff({
        name: 'src/new.ts',
        prevName: 'src/old.ts',
        type: 'rename-changed',
      })
    )

    expect(readGitFileMock).toHaveBeenCalledWith(
      '/tmp/repo',
      'src/old.ts',
      'HEAD'
    )
    expect(invokeMock).toHaveBeenCalledWith('read_file_content', {
      path: '/tmp/repo/src/new.ts',
    })
  })
})

describe('saveUncommittedDiffFile', () => {
  beforeEach(() => {
    invokeMock.mockReset()
    invokeMock.mockResolvedValue(undefined)
  })

  it('writes the working-tree file', async () => {
    await saveUncommittedDiffFile('/tmp/repo', 'src/a.ts', 'saved\n')

    expect(invokeMock).toHaveBeenCalledWith('write_file_content', {
      path: '/tmp/repo/src/a.ts',
      content: 'saved\n',
    })
  })

  it('does not write escaped paths', async () => {
    await expect(
      saveUncommittedDiffFile('/tmp/repo', '../outside.ts', 'nope')
    ).rejects.toThrow(/relative/)
    expect(invokeMock).not.toHaveBeenCalled()
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { invoke } from '@/lib/transport'
import { queryClient } from '@/lib/query-client'
import { projectsQueryKeys } from '@/services/projects'
import { useProjectsStore } from '@/store/projects-store'
import {
  cronSourceTitle,
  inferCronId,
  openProjectCronDefinition,
  resolveActiveProjectPath,
} from './project-cron'

vi.mock('@/lib/transport', () => ({
  invoke: vi.fn(),
}))

vi.mock('@/lib/environment', async importOriginal => {
  const actual = (await importOriginal()) as Record<string, unknown>
  return {
    ...actual,
    canOpenInEditor: () => true,
  }
})

const invokeMock = vi.mocked(invoke)

describe('inferCronId', () => {
  it('prefers the stored cron_id', () => {
    expect(
      inferCronId({
        cron_id: 'daily',
        source: 'cron',
        name: 'Custom title',
      })
    ).toBe('daily')
  })

  it('falls back to the default Cron: {id} session name', () => {
    expect(
      inferCronId({
        source: 'cron',
        name: 'Cron: jean-whatsnew',
      })
    ).toBe('jean-whatsnew')
  })

  it('ignores user-created sessions', () => {
    expect(inferCronId({ name: 'Cron: nope' })).toBeUndefined()
    expect(
      inferCronId({ source: 'nightshift', name: 'Cron: nope' })
    ).toBeUndefined()
  })
})

describe('cronSourceTitle', () => {
  it('includes the cron id when known', () => {
    expect(cronSourceTitle({ source: 'cron', cron_id: 'daily' })).toBe(
      'Created by project cron `daily`'
    )
  })

  it('falls back to a generic cron title', () => {
    expect(cronSourceTitle({ source: 'cron', name: 'Digest' })).toBe(
      'Created by project cron'
    )
  })
})

describe('resolveActiveProjectPath', () => {
  beforeEach(() => {
    queryClient.clear()
    useProjectsStore.setState({ selectedProjectId: null })
  })

  it('uses an explicit path first', () => {
    expect(resolveActiveProjectPath('/tmp/proj')).toBe('/tmp/proj')
  })

  it('falls back to the selected project', () => {
    useProjectsStore.setState({ selectedProjectId: 'p1' })
    queryClient.setQueryData(projectsQueryKeys.list(), [
      { id: 'p1', path: '/Users/me/proj' },
    ])
    expect(resolveActiveProjectPath()).toBe('/Users/me/proj')
  })
})

describe('openProjectCronDefinition', () => {
  beforeEach(() => {
    invokeMock.mockReset()
    queryClient.clear()
  })

  it('resolves the definition then opens the editor at that line', async () => {
    invokeMock
      .mockResolvedValueOnce({
        path: '/Users/me/proj/.agents/crons.yaml',
        relativePath: '.agents/crons.yaml',
        line: 12,
        cronId: 'daily',
      })
      .mockResolvedValueOnce(undefined)

    queryClient.setQueryData(['preferences'], { editor: 'cursor' })

    await openProjectCronDefinition({
      projectPath: '/Users/me/proj',
      cronId: 'daily',
      source: 'cron',
    })

    expect(invokeMock).toHaveBeenNthCalledWith(
      1,
      'resolve_project_cron_definition',
      { projectPath: '/Users/me/proj', cronId: 'daily' }
    )
    expect(invokeMock).toHaveBeenNthCalledWith(2, 'open_file_in_default_app', {
      path: '/Users/me/proj/.agents/crons.yaml',
      editor: 'cursor',
      line: 12,
    })
  })
})

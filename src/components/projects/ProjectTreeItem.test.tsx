import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useProjectsStore } from '@/store/projects-store'
import { useChatStore } from '@/store/chat-store'
import type { Project, Worktree } from '@/types/projects'
import { ProjectTreeItem } from './ProjectTreeItem'

const mocks = vi.hoisted(() => ({
  worktrees: [] as Worktree[],
}))

vi.mock('@/services/scratchpads', () => ({
  useNonEmptyScratchpads: () => ({ data: new Set<string>() }),
}))

vi.mock('@/services/projects', () => ({
  useWorktrees: () => ({ data: mocks.worktrees }),
  useAppDataDir: () => ({ data: '' }),
}))

vi.mock('@/services/git-status', () => ({
  useFetchWorktreesStatus: vi.fn(),
  useGitStatus: () => ({ data: null }),
  gitPush: vi.fn(),
  fetchWorktreesStatus: vi.fn(),
  performGitPull: vi.fn(),
}))

vi.mock('@/lib/transport', () => ({
  convertFileSrc: (path: string) => path,
  convertProjectFileSrc: (path: string) => path,
  invoke: vi.fn(),
}))

vi.mock('@/components/shared/NewIssuesBadge', () => ({
  NewIssuesBadge: () => null,
}))

vi.mock('@/components/shared/OpenPRsBadge', () => ({
  OpenPRsBadge: () => null,
}))

vi.mock('@/components/shared/FailedRunsBadge', () => ({
  FailedRunsBadge: () => null,
}))

vi.mock('@/components/shared/SecurityAlertsBadge', () => ({
  SecurityAlertsBadge: () => null,
}))

vi.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

vi.mock('./ProjectContextMenu', () => ({
  ProjectContextMenu: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
}))

vi.mock('./WorktreeList', () => ({
  WorktreeList: ({ projectId }: { projectId: string }) => (
    <div data-testid="worktree-list">Worktrees for {projectId}</div>
  ),
}))

function project(overrides: Partial<Project> = {}): Project {
  return {
    id: 'project-1',
    name: 'Demo Project',
    path: '/repo/demo',
    default_branch: 'main',
    added_at: 1,
    order: 0,
    ...overrides,
  }
}

function worktree(overrides: Partial<Worktree> = {}): Worktree {
  return {
    id: 'worktree-1',
    project_id: 'project-1',
    name: 'Worktree One',
    path: '/repo/demo/worktree-one',
    branch: 'worktree-one',
    created_at: 1,
    order: 0,
    status: 'ready',
    ...overrides,
  }
}

describe('ProjectTreeItem', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.worktrees = [worktree()]
    useProjectsStore.setState({
      selectedProjectId: null,
      selectedWorktreeId: null,
      expandedProjectIds: new Set<string>(),
      expandedWorktreeIds: new Set<string>(),
      expandedFolderIds: new Set<string>(),
      projectAccessTimestamps: {},
      projectCanvasSettings: {},
      addProjectDialogOpen: false,
      projectSettingsDialogOpen: false,
      projectSettingsProjectId: null,
      gitInitModalOpen: false,
      gitInitModalPath: null,
      editingFolderId: null,
    })
    useChatStore.setState({
      activeWorktreeId: null,
      activeWorktreePath: null,
    })
  })

  it('toggles project expansion from the fixed-position project icon without selecting the project', async () => {
    render(<ProjectTreeItem project={project()} />)

    expect(screen.queryByTestId('worktree-list')).not.toBeInTheDocument()

    await userEvent.click(
      screen.getByRole('button', {
        name: /expand demo project from project icon/i,
      })
    )

    expect(
      useProjectsStore.getState().expandedProjectIds.has('project-1')
    ).toBe(true)
    expect(useProjectsStore.getState().selectedProjectId).toBeNull()
    expect(screen.getByTestId('worktree-list')).toHaveTextContent(
      'Worktrees for project-1'
    )

    await userEvent.click(
      screen.getByRole('button', {
        name: /collapse demo project from project icon/i,
      })
    )

    expect(
      useProjectsStore.getState().expandedProjectIds.has('project-1')
    ).toBe(false)
    expect(useProjectsStore.getState().selectedProjectId).toBeNull()
    expect(screen.queryByTestId('worktree-list')).not.toBeInTheDocument()
  })
})

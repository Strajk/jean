import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useChatStore } from '@/store/chat-store'
import { useTerminalStore } from '@/store/terminal-store'
import { useUIStore } from '@/store/ui-store'
import { useProjectsStore } from '@/store/projects-store'
import {
  addTerminalTabForShortcut,
  blurFocusedTerminalForShortcut,
  closeActiveTerminalTabForShortcut,
  findKeybindingAction,
  getTerminalShortcutWorktreeId,
  isPlainSessionTerminalFocused,
  shouldAllowKeybindingThroughOpenOverlay,
  shouldLetPlanDialogHandleAction,
  switchActiveTerminalTabByIndexForShortcut,
  toggleActiveSessionUnreadForShortcut,
  toggleSelectedSidebarExpansionForShortcut,
} from './useMainWindowEventListeners'
import { DEFAULT_KEYBINDINGS } from '@/types/keybindings'
import { chatQueryKeys } from '@/services/chat'
import type { Session, WorktreeSessions } from '@/types/chat'

const { mockInvoke, mockListen, mockDisposeTerminal } = vi.hoisted(() => ({
  mockInvoke: vi.fn().mockResolvedValue(undefined),
  mockListen: vi.fn().mockResolvedValue(() => {
    /* noop cleanup */
  }),
  mockDisposeTerminal: vi.fn(),
}))

vi.mock('@/lib/transport', () => ({
  invoke: mockInvoke,
  listen: mockListen,
}))

vi.mock('@/lib/terminal-instances', () => ({
  disposeTerminal: mockDisposeTerminal,
  startHeadless: vi.fn(),
}))

function focusTerminal() {
  document.body.innerHTML = ''

  const terminal = document.createElement('div')
  terminal.className = 'xterm'

  const input = document.createElement('textarea')
  terminal.appendChild(input)
  document.body.appendChild(terminal)

  input.focus()
  return input
}

function focusPlainSessionTerminal() {
  document.body.innerHTML = ''

  const root = document.createElement('div')
  root.setAttribute('data-terminal-surface', 'session')

  const terminal = document.createElement('div')
  terminal.className = 'xterm'

  const input = document.createElement('textarea')
  terminal.appendChild(input)
  root.appendChild(terminal)
  document.body.appendChild(root)

  input.focus()
  return input
}

describe('useMainWindowEventListeners terminal shortcuts', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    document.body.innerHTML = ''

    useChatStore.setState({
      activeWorktreeId: null,
      activeWorktreePath: null,
      activeSessionIds: {},
      reviewResults: {},
      reviewSidebarVisible: false,
      fixedReviewFindings: {},
      worktreePaths: {},
      sendingSessionIds: {},
      sendStartedAt: {},
      waitingForInputSessionIds: {},
      sessionWorktreeMap: {},
      streamingContents: {},
      activeToolCalls: {},
      streamingContentBlocks: {},
      streamingThinkingContent: {},
      inputDrafts: {},
      executionModes: {},
      thinkingLevels: {},
      selectedModels: {},
      answeredQuestions: {},
      submittedAnswers: {},
      errors: {},
      lastSentMessages: {},
      setupScriptResults: {},
      pendingImages: {},
      pendingFiles: {},
      pendingTextFiles: {},
      activeTodos: {},
      fixedFindings: {},
      streamingPlanApprovals: {},
      messageQueues: {},
      executingModes: {},
      approvedTools: {},
      pendingPermissionDenials: {},
      deniedMessageContext: {},
      lastCompaction: {},
      compactingSessions: {},
      reviewingSessions: {},
      sessionLabels: {},
      savingContext: {},
      skippedQuestionSessions: {},
    })

    useTerminalStore.setState({
      terminals: {},
      activeTerminalIds: {},
      runningTerminals: new Set(),
      failedTerminals: new Set(),
      terminalVisible: false,
      terminalPanelOpen: {},
      terminalHeight: 30,
      modalTerminalOpen: {},
      modalTerminalDockMode: 'floating',
      modalTerminalWidth: 400,
      modalTerminalHeight: 280,
    })

    useProjectsStore.setState({
      selectedProjectId: null,
      selectedWorktreeId: null,
      expandedProjectIds: new Set<string>(),
      expandedWorktreeIds: new Set<string>(),
      expandedFolderIds: new Set<string>(),
      projectSettingsDialogOpen: false,
    })

    useUIStore.setState({
      sessionChatModalOpen: false,
      sessionChatModalWorktreeId: null,
      loadContextModalOpen: false,
      magicModalOpen: false,
      openInModalOpen: false,
      newWorktreeModalOpen: false,
      commandPaletteOpen: false,
      preferencesOpen: false,
      releaseNotesModalOpen: false,
      updatePrModalOpen: false,
      planDialogOpen: false,
      gitDiffModalOpen: false,
      githubDashboardOpen: false,
      sessionPrimarySurface: {},
      sessionTerminalIds: {},
      newSessionModeTarget: null,
    })
  })

  it('maps Option+Cmd arrow shortcuts to medium chat scroll actions', () => {
    expect(findKeybindingAction('mod+alt+arrowup', DEFAULT_KEYBINDINGS)).toBe(
      'scroll_chat_up_medium'
    )
    expect(findKeybindingAction('mod+alt+arrowdown', DEFAULT_KEYBINDINGS)).toBe(
      'scroll_chat_down_medium'
    )
  })

  it('maps Option+Cmd+E to regenerate session title', () => {
    expect(findKeybindingAction('mod+alt+e', DEFAULT_KEYBINDINGS)).toBe(
      'regenerate_session_title'
    )
  })

  it('maps Cmd/Ctrl+Shift+U to toggle current session read/unread', () => {
    expect(findKeybindingAction('mod+shift+u', DEFAULT_KEYBINDINGS)).toBe(
      'toggle_active_session_unread'
    )
  })

  it('toggles the active actionable session unread state', async () => {
    const queryClient = new QueryClient()
    const session = {
      id: 'session-1',
      name: 'Session one',
      order: 0,
      created_at: 1,
      updated_at: 2_000,
      last_opened_at: 3_000,
      messages: [],
      last_run_status: 'completed',
    } as Session
    const sessions: WorktreeSessions = {
      worktree_id: 'worktree-1',
      active_session_id: 'session-1',
      version: 2,
      sessions: [session],
    }
    queryClient.setQueryData(chatQueryKeys.sessions('worktree-1'), sessions)
    useChatStore.setState({
      activeWorktreeId: 'worktree-1',
      activeSessionIds: { 'worktree-1': 'session-1' },
    })

    await expect(
      toggleActiveSessionUnreadForShortcut(queryClient)
    ).resolves.toBe(true)

    expect(mockInvoke).toHaveBeenCalledWith('clear_session_last_opened', {
      sessionId: 'session-1',
    })
    expect(
      queryClient.getQueryData<WorktreeSessions>(
        chatQueryKeys.sessions('worktree-1')
      )?.sessions[0]?.last_opened_at
    ).toBeUndefined()
  })

  it('does not resolve terminal shortcuts when the terminal is open but unfocused', () => {
    useChatStore.setState({ activeWorktreeId: 'canvas-worktree' })
    useTerminalStore.setState({
      terminalPanelOpen: { 'canvas-worktree': true },
      terminalVisible: true,
    })

    expect(getTerminalShortcutWorktreeId()).toBeNull()
  })

  it('resolves terminal shortcuts against the modal worktree', () => {
    focusTerminal()

    useChatStore.setState({ activeWorktreeId: 'canvas-worktree' })
    useUIStore.setState({
      sessionChatModalOpen: true,
      sessionChatModalWorktreeId: 'modal-worktree',
    })
    useTerminalStore.setState({
      modalTerminalOpen: { 'modal-worktree': true },
    })

    expect(getTerminalShortcutWorktreeId()).toBe('modal-worktree')
  })

  it('resolves terminal shortcuts when the modal terminal is docked', () => {
    focusTerminal()

    useUIStore.setState({
      sessionChatModalOpen: true,
      sessionChatModalWorktreeId: 'modal-worktree',
    })
    useTerminalStore.setState({
      modalTerminalOpen: { 'modal-worktree': true },
      modalTerminalDockMode: 'bottom',
    })

    expect(getTerminalShortcutWorktreeId()).toBe('modal-worktree')
  })

  it('uses the terminal shortcut path to open a new terminal tab for the modal worktree', () => {
    focusTerminal()

    useUIStore.setState({
      sessionChatModalOpen: true,
      sessionChatModalWorktreeId: 'modal-worktree',
    })
    useTerminalStore.setState({
      terminals: {
        'modal-worktree': [
          {
            id: 'term-1',
            worktreeId: 'modal-worktree',
            command: null,
            label: 'Shell',
          },
        ],
      },
      activeTerminalIds: { 'modal-worktree': 'term-1' },
      modalTerminalOpen: { 'modal-worktree': true },
      terminalVisible: true,
    })

    expect(addTerminalTabForShortcut()).toBe(true)

    expect(
      useTerminalStore.getState().terminals['modal-worktree']
    ).toHaveLength(2)
  })

  it('lets focused full-screen plain terminal sessions own keybindings', () => {
    focusPlainSessionTerminal()

    useChatStore.setState({ activeWorktreeId: 'worktree-1' })
    useUIStore.setState({
      sessionPrimarySurface: { 'session-1': 'terminal' },
      sessionTerminalIds: { 'session-1': 'term-1' },
    })

    expect(isPlainSessionTerminalFocused()).toBe(true)
    expect(getTerminalShortcutWorktreeId()).toBeNull()
    expect(addTerminalTabForShortcut()).toBe(false)
  })

  it('unfocuses focused full-screen plain terminal sessions for the escape hatch shortcut', () => {
    const input = focusPlainSessionTerminal()

    expect(document.activeElement).toBe(input)
    expect(blurFocusedTerminalForShortcut()).toBe(true)
    expect(document.activeElement).not.toBe(input)
    expect(isPlainSessionTerminalFocused()).toBe(false)
  })

  it('unfocuses focused side terminals for the escape hatch shortcut', () => {
    const input = focusTerminal()

    expect(document.activeElement).toBe(input)
    expect(blurFocusedTerminalForShortcut()).toBe(true)
    expect(document.activeElement).not.toBe(input)
    expect(getTerminalShortcutWorktreeId()).toBeNull()
  })

  it('uses the terminal shortcut path to close the active terminal tab for the modal worktree', () => {
    focusTerminal()

    useUIStore.setState({
      sessionChatModalOpen: true,
      sessionChatModalWorktreeId: 'modal-worktree',
    })
    useTerminalStore.setState({
      terminals: {
        'modal-worktree': [
          {
            id: 'term-1',
            worktreeId: 'modal-worktree',
            command: null,
            label: 'Shell',
          },
        ],
      },
      activeTerminalIds: { 'modal-worktree': 'term-1' },
      modalTerminalOpen: { 'modal-worktree': true },
      terminalVisible: true,
    })

    expect(closeActiveTerminalTabForShortcut()).toBe(true)

    expect(mockInvoke).toHaveBeenCalledWith('stop_terminal', {
      terminalId: 'term-1',
    })
    expect(mockDisposeTerminal).toHaveBeenCalledWith('term-1')
    expect(useTerminalStore.getState().terminals['modal-worktree']).toEqual([])
    expect(
      useTerminalStore.getState().modalTerminalOpen['modal-worktree']
    ).toBe(false)
  })

  it('switches the active terminal tab by index for the modal worktree', () => {
    focusTerminal()

    useUIStore.setState({
      sessionChatModalOpen: true,
      sessionChatModalWorktreeId: 'modal-worktree',
    })
    useTerminalStore.setState({
      terminals: {
        'modal-worktree': [
          {
            id: 'term-1',
            worktreeId: 'modal-worktree',
            command: null,
            label: 'Shell',
          },
          {
            id: 'term-2',
            worktreeId: 'modal-worktree',
            command: 'bun run dev',
            label: 'dev',
          },
        ],
      },
      activeTerminalIds: { 'modal-worktree': 'term-1' },
      modalTerminalOpen: { 'modal-worktree': true },
      terminalVisible: true,
    })

    expect(switchActiveTerminalTabByIndexForShortcut(1)).toBe(true)
    expect(
      useTerminalStore.getState().activeTerminalIds['modal-worktree']
    ).toBe('term-2')
  })

  it('consumes invalid terminal tab indexes without falling back to session switching', () => {
    focusTerminal()

    useUIStore.setState({
      sessionChatModalOpen: true,
      sessionChatModalWorktreeId: 'modal-worktree',
    })
    useTerminalStore.setState({
      terminals: {
        'modal-worktree': [
          {
            id: 'term-1',
            worktreeId: 'modal-worktree',
            command: null,
            label: 'Shell',
          },
        ],
      },
      activeTerminalIds: { 'modal-worktree': 'term-1' },
      modalTerminalOpen: { 'modal-worktree': true },
      terminalVisible: true,
    })

    expect(switchActiveTerminalTabByIndexForShortcut(8)).toBe(true)
    expect(
      useTerminalStore.getState().activeTerminalIds['modal-worktree']
    ).toBe('term-1')
  })
})

describe('shouldLetPlanDialogHandleAction', () => {
  it('returns true for approve actions when the plan dialog is open', () => {
    expect(shouldLetPlanDialogHandleAction('approve_plan', true)).toBe(true)
    expect(shouldLetPlanDialogHandleAction('approve_plan_yolo', true)).toBe(
      true
    )
    expect(
      shouldLetPlanDialogHandleAction('approve_plan_worktree_build', true)
    ).toBe(true)
    expect(
      shouldLetPlanDialogHandleAction('approve_plan_worktree_yolo', true)
    ).toBe(true)
  })

  it('returns false for non-approve actions or when the dialog is closed', () => {
    expect(shouldLetPlanDialogHandleAction('open_plan', true)).toBe(false)
    expect(shouldLetPlanDialogHandleAction('approve_plan', false)).toBe(false)
  })
})

describe('dialog overlay keybinding passthrough', () => {
  beforeEach(() => {
    useUIStore.setState({
      gitDiffModalOpen: false,
      openInModalOpen: false,
    })
  })

  it('maps Cmd/Ctrl+O to the Open In action', () => {
    expect(
      findKeybindingAction('mod+o', {
        open_in_modal: 'mod+o',
        open_magic_modal: 'mod+m',
      })
    ).toBe('open_in_modal')
  })

  it('allows Open In through while the git diff modal is open', () => {
    useUIStore.setState({ gitDiffModalOpen: true })

    expect(
      shouldAllowKeybindingThroughOpenOverlay(
        'open_in_modal',
        useUIStore.getState()
      )
    ).toBe(true)
  })

  it('keeps unrelated shortcuts blocked by an open git diff modal', () => {
    useUIStore.setState({ gitDiffModalOpen: true })

    expect(
      shouldAllowKeybindingThroughOpenOverlay(
        'open_magic_modal',
        useUIStore.getState()
      )
    ).toBe(false)
  })

  it('does not allow Open In through other dialogs', () => {
    expect(
      shouldAllowKeybindingThroughOpenOverlay(
        'open_in_modal',
        useUIStore.getState()
      )
    ).toBe(false)
  })
})

describe('selected sidebar expansion shortcut', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    useProjectsStore.setState({
      selectedProjectId: null,
      selectedWorktreeId: null,
      expandedProjectIds: new Set<string>(),
      expandedWorktreeIds: new Set<string>(),
    })
    useChatStore.setState({
      activeWorktreeId: null,
      activeWorktreePath: null,
    })
    useUIStore.setState({
      sessionChatModalOpen: false,
      sessionChatModalWorktreeId: null,
    })
  })

  it('maps Cmd/Ctrl+Alt+W to the selected sidebar toggle action', () => {
    expect(findKeybindingAction('mod+alt+w', DEFAULT_KEYBINDINGS)).toBe(
      'toggle_selected_sidebar_expanded'
    )
  })

  it('toggles the selected project when no worktree is selected', () => {
    useProjectsStore.setState({ selectedProjectId: 'project-1' })

    expect(toggleSelectedSidebarExpansionForShortcut()).toBe(true)
    expect(
      useProjectsStore.getState().expandedProjectIds.has('project-1')
    ).toBe(true)

    expect(toggleSelectedSidebarExpansionForShortcut()).toBe(true)
    expect(
      useProjectsStore.getState().expandedProjectIds.has('project-1')
    ).toBe(false)
  })

  it('expands the selected project before toggling selected worktree sessions', () => {
    useProjectsStore.setState({
      selectedProjectId: 'project-1',
      selectedWorktreeId: 'worktree-1',
    })

    expect(toggleSelectedSidebarExpansionForShortcut()).toBe(true)
    expect(
      useProjectsStore.getState().expandedProjectIds.has('project-1')
    ).toBe(true)
    expect(
      useProjectsStore.getState().expandedWorktreeIds.has('worktree-1')
    ).toBe(true)

    expect(toggleSelectedSidebarExpansionForShortcut()).toBe(true)
    expect(
      useProjectsStore.getState().expandedWorktreeIds.has('worktree-1')
    ).toBe(false)
    expect(
      useProjectsStore.getState().expandedProjectIds.has('project-1')
    ).toBe(true)
  })

  it('prefers the active session modal worktree over sidebar selection', () => {
    useProjectsStore.setState({
      selectedProjectId: 'project-1',
      selectedWorktreeId: 'sidebar-worktree',
    })
    useUIStore.setState({
      sessionChatModalOpen: true,
      sessionChatModalWorktreeId: 'modal-worktree',
    })

    expect(toggleSelectedSidebarExpansionForShortcut()).toBe(true)
    expect(
      useProjectsStore.getState().expandedWorktreeIds.has('modal-worktree')
    ).toBe(true)
    expect(
      useProjectsStore.getState().expandedWorktreeIds.has('sidebar-worktree')
    ).toBe(false)
  })
})

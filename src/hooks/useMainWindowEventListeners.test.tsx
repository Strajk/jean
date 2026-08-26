import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useChatStore } from '@/store/chat-store'
import { useTerminalStore } from '@/store/terminal-store'
import { useUIStore } from '@/store/ui-store'
import { useProjectsStore } from '@/store/projects-store'
import {
  addTerminalTabForShortcut,
  advanceSessionPickerTab,
  allowsKeybindingRepeat,
  applyCacheInvalidationKeys,
  applySessionRenamedToCaches,
  blurFocusedTerminalForShortcut,
  closeActiveTerminalTabForShortcut,
  findKeybindingAction,
  getTerminalShortcutWorktreeId,
  isPlainSessionTerminalFocused,
  shouldAllowKeybindingThroughOpenOverlay,
  shouldLetChatInputHandleAction,
  shouldLetPlanDialogHandleAction,
  handleSessionBookmarkShortcut,
  matchSessionBookmarkShortcut,
  resetPendingBookmarkOverwrite,
  switchActiveTerminalTabByIndexForShortcut,
  toggleActiveSessionSavedForShortcut,
  toggleActiveSessionUnreadForShortcut,
  toggleEphemeralPanelForShortcut,
  toggleSelectedSidebarExpansionForShortcut,
  useWindowKeyboardFocusRestore,
} from './useMainWindowEventListeners'
import { useEphemeralStore } from '@/store/ephemeral-store'
import { chatQueryKeys } from '@/services/chat'
import { projectsQueryKeys } from '@/services/projects'
import { useSessionBookmarksStore } from '@/store/session-bookmarks-store'
import { DEFAULT_KEYBINDINGS } from '@/types/keybindings'
import type {
  AllSessionsResponse,
  Session,
  WorktreeSessions,
} from '@/types/chat'

describe('shouldLetChatInputHandleAction', () => {
  it('lets Cmd/Ctrl+Enter reach the chat input when no plan dialog is open', () => {
    const input = document.createElement('textarea')
    input.setAttribute('data-chat-input', '')

    expect(shouldLetChatInputHandleAction('approve_plan', input, false)).toBe(
      true
    )
  })

  it('keeps plan approval handling when the plan dialog is open', () => {
    const input = document.createElement('textarea')
    input.setAttribute('data-chat-input', '')

    expect(shouldLetChatInputHandleAction('approve_plan', input, true)).toBe(
      false
    )
  })
})

const { mockInvoke, mockListen, mockDisposeTerminal, mockEnvironment } =
  vi.hoisted(() => ({
    mockInvoke: vi.fn().mockResolvedValue(undefined),
    mockListen: vi.fn().mockResolvedValue(() => {
      /* noop cleanup */
    }),
    mockDisposeTerminal: vi.fn(),
    mockEnvironment: {
      native: true,
      mobile: false,
    },
  }))

vi.mock('@/lib/transport', () => ({
  invoke: mockInvoke,
  listen: mockListen,
  listenLocal: mockListen,
}))

vi.mock('@/lib/environment', async importOriginal => ({
  ...((await importOriginal()) as object),
  isNativeApp: () => mockEnvironment.native,
}))

vi.mock('@/hooks/use-mobile', () => ({
  useIsMobile: () => mockEnvironment.mobile,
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

describe('useWindowKeyboardFocusRestore', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mockEnvironment.native = true
    mockEnvironment.mobile = false
    document.body.innerHTML = ''
    document.body.tabIndex = -1
    document.body.focus()
  })

  it.each([
    ['mobile', true, true],
    ['web', false, false],
  ])(
    'does not focus the chat input after %s activation',
    (_, native, mobile) => {
      mockEnvironment.native = native
      mockEnvironment.mobile = mobile

      const input = document.createElement('textarea')
      document.body.appendChild(input)
      const focusInput = () => input.focus()
      window.addEventListener('focus-chat-input', focusInput)

      const { unmount } = renderHook(() => useWindowKeyboardFocusRestore())
      window.dispatchEvent(new Event('focus'))
      vi.runAllTimers()

      expect(document.activeElement).toBe(document.body)

      unmount()
      window.removeEventListener('focus-chat-input', focusInput)
      vi.useRealTimers()
    }
  )
})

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

  it('maps Home and End to transcript edge jumps', () => {
    expect(findKeybindingAction('home', DEFAULT_KEYBINDINGS)).toBe(
      'scroll_chat_to_start'
    )
    expect(findKeybindingAction('end', DEFAULT_KEYBINDINGS)).toBe(
      'scroll_chat_to_end'
    )
  })

  it('maps PageUp and PageDown to transcript page scroll', () => {
    expect(findKeybindingAction('pageup', DEFAULT_KEYBINDINGS)).toBe(
      'scroll_chat_page_up'
    )
    expect(findKeybindingAction('pagedown', DEFAULT_KEYBINDINGS)).toBe(
      'scroll_chat_page_down'
    )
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

  it('does not bind clear session context by default', () => {
    expect(findKeybindingAction('mod+shift+k', DEFAULT_KEYBINDINGS)).toBeNull()
    expect(findKeybindingAction('', DEFAULT_KEYBINDINGS)).toBeNull()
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

  it('maps Option+Cmd+S / Option+Cmd+B to the saved shortcuts', () => {
    expect(findKeybindingAction('mod+alt+s', DEFAULT_KEYBINDINGS)).toBe(
      'toggle_active_session_saved'
    )
    expect(findKeybindingAction('mod+alt+b', DEFAULT_KEYBINDINGS)).toBe(
      'open_saved_sessions'
    )
  })

  it('saves the active session and marks it read (leaves the unread queue)', async () => {
    const queryClient = new QueryClient()
    const session = {
      id: 'session-1',
      name: 'Session one',
      order: 0,
      created_at: 1,
      updated_at: 2_000,
      last_opened_at: 1_000, // opened before update → unread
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
      toggleActiveSessionSavedForShortcut(queryClient)
    ).resolves.toBe(true)

    // Saving both marks saved AND marks read.
    expect(mockInvoke).toHaveBeenCalledWith('set_session_saved', {
      sessionId: 'session-1',
    })
    expect(mockInvoke).toHaveBeenCalledWith('set_session_last_opened', {
      sessionId: 'session-1',
    })
    const patched = queryClient.getQueryData<WorktreeSessions>(
      chatQueryKeys.sessions('worktree-1')
    )?.sessions[0]
    expect(patched?.saved_at).toBeGreaterThan(0)
    // last_opened_at bumped past updated_at → no longer unread.
    expect(patched?.last_opened_at).toBeGreaterThanOrEqual(2_000)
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
      runningTerminals: new Set(),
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

  it('asks for confirmation instead of killing a running terminal via shortcut (issue #56)', () => {
    focusTerminal()

    useUIStore.setState({
      sessionChatModalOpen: true,
      sessionChatModalWorktreeId: 'modal-worktree',
    })
    useTerminalStore.setState({
      terminals: {
        'modal-worktree': [
          {
            id: 'term-running',
            worktreeId: 'modal-worktree',
            command: 'bun run dev',
            label: 'dev',
          },
        ],
      },
      activeTerminalIds: { 'modal-worktree': 'term-running' },
      modalTerminalOpen: { 'modal-worktree': true },
      terminalVisible: true,
      runningTerminals: new Set(['term-running']),
    })

    const confirmListener = vi.fn()
    window.addEventListener('confirm-close-terminal', confirmListener)

    expect(closeActiveTerminalTabForShortcut()).toBe(true)

    expect(confirmListener).toHaveBeenCalledTimes(1)
    const event = confirmListener.mock.calls[0]?.[0] as CustomEvent | undefined
    expect(event?.detail).toEqual({
      worktreeId: 'modal-worktree',
      terminalId: 'term-running',
    })
    expect(mockInvoke).not.toHaveBeenCalledWith('stop_terminal', {
      terminalId: 'term-running',
    })
    expect(mockDisposeTerminal).not.toHaveBeenCalled()
    expect(
      useTerminalStore.getState().terminals['modal-worktree']
    ).toHaveLength(1)

    window.removeEventListener('confirm-close-terminal', confirmListener)
  })

  it('allows key-repeat only for scroll/navigation actions (issue #56)', () => {
    expect(allowsKeybindingRepeat('scroll_chat_up')).toBe(true)
    expect(allowsKeybindingRepeat('scroll_chat_down_small')).toBe(true)
    expect(allowsKeybindingRepeat('scroll_chat_page_up')).toBe(true)
    expect(allowsKeybindingRepeat('scroll_chat_page_down')).toBe(true)
    expect(allowsKeybindingRepeat('next_session')).toBe(true)
    expect(allowsKeybindingRepeat('previous_session')).toBe(true)

    expect(allowsKeybindingRepeat('close_session_or_worktree')).toBe(false)
    expect(allowsKeybindingRepeat('new_session')).toBe(false)
    expect(allowsKeybindingRepeat('cancel_prompt')).toBe(false)
    expect(allowsKeybindingRepeat('approve_plan')).toBe(false)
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
      sessionHistoryOpen: false,
      sessionChatModalOpen: false,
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

  it.each(['toggle_zen_mode', 'clear_session_context'] as const)(
    'allows %s through the open session chat modal',
    action => {
      useUIStore.setState({ sessionChatModalOpen: true })

      expect(
        shouldAllowKeybindingThroughOpenOverlay(action, useUIStore.getState())
      ).toBe(true)
    }
  )

  it('allows the conversation minimap shortcut through open overlays so it can close itself', () => {
    expect(
      shouldAllowKeybindingThroughOpenOverlay(
        'open_chat_minimap',
        useUIStore.getState()
      )
    ).toBe(true)
  })

  it('allows the keyboard cheatsheet shortcut through open overlays so it can toggle', () => {
    expect(
      shouldAllowKeybindingThroughOpenOverlay(
        'open_keyboard_cheatsheet',
        useUIStore.getState()
      )
    ).toBe(true)
  })

  it('allows next/previous session through the session picker so they cycle its tabs', () => {
    useUIStore.setState({ sessionHistoryOpen: true })

    expect(
      shouldAllowKeybindingThroughOpenOverlay(
        'next_session',
        useUIStore.getState()
      )
    ).toBe(true)
    expect(
      shouldAllowKeybindingThroughOpenOverlay(
        'previous_session',
        useUIStore.getState()
      )
    ).toBe(true)
  })

  it('does not let next/previous session through other overlays', () => {
    useUIStore.setState({ sessionHistoryOpen: false, gitDiffModalOpen: true })

    expect(
      shouldAllowKeybindingThroughOpenOverlay(
        'next_session',
        useUIStore.getState()
      )
    ).toBe(false)
    expect(
      shouldAllowKeybindingThroughOpenOverlay(
        'previous_session',
        useUIStore.getState()
      )
    ).toBe(false)
  })
})

describe('advanceSessionPickerTab', () => {
  beforeEach(() => {
    useUIStore.setState({
      sessionHistoryOpen: false,
      sessionPickerMode: 'finished',
    })
  })

  it('cycles picker tabs only while the session picker is open', () => {
    expect(advanceSessionPickerTab('next')).toBe(false)
    expect(useUIStore.getState().sessionPickerMode).toBe('finished')

    useUIStore.setState({ sessionHistoryOpen: true })
    expect(advanceSessionPickerTab('next')).toBe(true)
    expect(useUIStore.getState().sessionPickerMode).toBe('history')
    expect(advanceSessionPickerTab('previous')).toBe(true)
    expect(useUIStore.getState().sessionPickerMode).toBe('finished')
  })
})

describe('applySessionRenamedToCaches', () => {
  const worktreeId = 'wt-1'
  const sessionId = 'sess-1'

  function seedSessionCaches(queryClient: QueryClient) {
    const sessions: WorktreeSessions = {
      worktree_id: worktreeId,
      sessions: [
        {
          id: sessionId,
          name: 'Session 1',
          order: 0,
          created_at: 0,
          updated_at: 0,
          messages: [],
        } as Session,
      ],
      active_session_id: sessionId,
      version: 2,
    }
    queryClient.setQueryData(chatQueryKeys.sessions(worktreeId), sessions)
    queryClient.setQueryData(
      [...chatQueryKeys.sessions(worktreeId), 'with-counts'],
      sessions
    )
    queryClient.setQueryData(
      chatQueryKeys.session(sessionId),
      sessions.sessions[0]
    )
    queryClient.setQueryData<AllSessionsResponse>(['all-sessions'], {
      entries: [
        {
          project_id: 'p1',
          project_name: 'Project',
          worktree_id: worktreeId,
          worktree_name: 'main',
          worktree_path: '/tmp/wt',
          sessions: sessions.sessions,
        },
      ],
    })
  }

  it('updates base sessions, with-counts, session detail, and all-sessions caches', () => {
    const queryClient = new QueryClient()
    seedSessionCaches(queryClient)

    applySessionRenamedToCaches(
      queryClient,
      worktreeId,
      sessionId,
      'Fix auto naming'
    )

    const base = queryClient.getQueryData<WorktreeSessions>(
      chatQueryKeys.sessions(worktreeId)
    )
    const withCounts = queryClient.getQueryData<WorktreeSessions>([
      ...chatQueryKeys.sessions(worktreeId),
      'with-counts',
    ])
    const detail = queryClient.getQueryData<Session>(
      chatQueryKeys.session(sessionId)
    )
    const all = queryClient.getQueryData<AllSessionsResponse>(['all-sessions'])

    expect(base?.sessions[0]?.name).toBe('Fix auto naming')
    expect(withCounts?.sessions[0]?.name).toBe('Fix auto naming')
    expect(detail?.name).toBe('Fix auto naming')
    expect(all?.entries[0]?.sessions[0]?.name).toBe('Fix auto naming')
  })
})

describe('applyCacheInvalidationKeys', () => {
  it('invalidates chat queries and all-sessions for sessions keys', () => {
    const queryClient = new QueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

    applyCacheInvalidationKeys(queryClient, ['sessions'])

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: chatQueryKeys.all,
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['all-sessions'],
    })
  })

  it('invalidates projects queries for projects keys', () => {
    const queryClient = new QueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

    applyCacheInvalidationKeys(queryClient, ['projects'])

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: projectsQueryKeys.all,
    })
    expect(invalidateSpy).not.toHaveBeenCalledWith({
      queryKey: ['all-sessions'],
    })
  })

  it('invalidates both chat and all-sessions when sessions is among multiple keys', () => {
    const queryClient = new QueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

    applyCacheInvalidationKeys(queryClient, ['preferences', 'sessions'])

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['preferences'],
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: chatQueryKeys.all,
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['all-sessions'],
    })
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

function bookmarkKey(
  digit: number,
  modifiers: {
    ctrlKey?: boolean
    altKey?: boolean
    metaKey?: boolean
    shiftKey?: boolean
    repeat?: boolean
  } = {}
) {
  return new KeyboardEvent('keydown', {
    key: String(digit),
    code: `Digit${digit}`,
    ...modifiers,
  })
}

describe('session bookmark shortcuts', () => {
  beforeEach(() => {
    resetPendingBookmarkOverwrite()
    useSessionBookmarksStore.setState({ bookmarks: {} })
    useChatStore.setState({
      activeWorktreeId: 'worktree-1',
      activeSessionIds: { 'worktree-1': 'session-1' },
    })
    useUIStore.setState({
      sessionChatModalOpen: false,
      sessionChatModalWorktreeId: null,
    })
    useProjectsStore.setState({
      selectedProjectId: 'project-1',
      selectedWorktreeId: 'worktree-1',
    })
  })

  it('maps Ctrl+digit to recall and Option+digit to assign', () => {
    expect(
      matchSessionBookmarkShortcut(bookmarkKey(3, { ctrlKey: true }))
    ).toEqual({ action: 'recall', slot: 3 })
    expect(
      matchSessionBookmarkShortcut(bookmarkKey(3, { altKey: true }))
    ).toEqual({ action: 'assign', slot: 3 })
    expect(
      matchSessionBookmarkShortcut(
        bookmarkKey(3, { ctrlKey: true, altKey: true })
      )
    ).toEqual({ action: 'assign', slot: 3 })
  })

  it('assigns from Option+digit even when macOS rewrites e.key to a special character', () => {
    expect(
      matchSessionBookmarkShortcut(
        new KeyboardEvent('keydown', {
          key: '¡',
          code: 'Digit1',
          altKey: true,
        })
      )
    ).toEqual({ action: 'assign', slot: 1 })
  })

  it('ignores Cmd, Shift, repeats, and Digit0', () => {
    expect(
      matchSessionBookmarkShortcut(bookmarkKey(3, { metaKey: true }))
    ).toBeNull()
    expect(
      matchSessionBookmarkShortcut(
        bookmarkKey(3, { ctrlKey: true, shiftKey: true })
      )
    ).toBeNull()
    expect(
      matchSessionBookmarkShortcut(
        bookmarkKey(3, { altKey: true, repeat: true })
      )
    ).toBeNull()
    expect(
      matchSessionBookmarkShortcut(bookmarkKey(0, { ctrlKey: true }))
    ).toBeNull()
  })

  it('assigns the active session with Option+digit', () => {
    const queryClient = new QueryClient()
    const event = bookmarkKey(4, { altKey: true })
    const preventDefault = vi.spyOn(event, 'preventDefault')

    expect(handleSessionBookmarkShortcut(event, queryClient)).toBe(true)
    expect(preventDefault).toHaveBeenCalled()
    expect(useSessionBookmarksStore.getState().getBookmark(4)).toBe('session-1')
  })

  it('assigns from the session modal when the canvas worktree is cleared', () => {
    const queryClient = new QueryClient()
    useChatStore.setState({
      activeWorktreeId: null,
      activeSessionIds: { 'modal-worktree': 'session-modal' },
    })
    useUIStore.setState({
      sessionChatModalOpen: true,
      sessionChatModalWorktreeId: 'modal-worktree',
    })

    expect(
      handleSessionBookmarkShortcut(
        bookmarkKey(2, { altKey: true }),
        queryClient
      )
    ).toBe(true)
    expect(useSessionBookmarksStore.getState().getBookmark(2)).toBe(
      'session-modal'
    )
  })

  it('recalls a bookmarked session with Ctrl+digit even when Control is not a mod key', () => {
    const queryClient = new QueryClient()
    const session = {
      id: 'session-1',
      name: 'Bookmarked session',
      order: 0,
      created_at: 1,
      updated_at: 2,
      messages: [],
    } as Session
    queryClient.setQueryData<AllSessionsResponse>(['all-sessions'], {
      entries: [
        {
          project_id: 'project-1',
          project_name: 'Project',
          worktree_id: 'worktree-1',
          worktree_name: 'main',
          worktree_path: '/tmp/wt',
          sessions: [session],
        },
      ],
    })
    useSessionBookmarksStore.getState().assignBookmark(7, 'session-1')
    useChatStore.setState({
      activeWorktreeId: null,
      activeSessionIds: {},
    })

    const event = bookmarkKey(7, { ctrlKey: true })

    expect(handleSessionBookmarkShortcut(event, queryClient)).toBe(true)
    expect(useChatStore.getState().activeSessionIds['worktree-1']).toBe(
      'session-1'
    )
  })

  it('does not overwrite an occupied slot until Option+digit is pressed again', () => {
    const queryClient = new QueryClient()
    queryClient.setQueryData<AllSessionsResponse>(['all-sessions'], {
      entries: [
        {
          project_id: 'project-1',
          project_name: 'Project',
          worktree_id: 'worktree-1',
          worktree_name: 'main',
          worktree_path: '/tmp/wt',
          sessions: [
            {
              id: 'session-occupant',
              name: 'Occupant',
              order: 0,
              created_at: 1,
              updated_at: 2,
              messages: [],
            } as Session,
          ],
        },
      ],
    })
    useSessionBookmarksStore.getState().assignBookmark(3, 'session-occupant')

    expect(
      handleSessionBookmarkShortcut(
        bookmarkKey(3, { altKey: true }),
        queryClient
      )
    ).toBe(true)
    expect(useSessionBookmarksStore.getState().getBookmark(3)).toBe(
      'session-occupant'
    )

    expect(
      handleSessionBookmarkShortcut(
        bookmarkKey(3, { altKey: true }),
        queryClient
      )
    ).toBe(true)
    expect(useSessionBookmarksStore.getState().getBookmark(3)).toBe('session-1')
  })

  it('does not treat Cmd+digit as a bookmark (session/worktree switching)', () => {
    const queryClient = new QueryClient()
    expect(
      handleSessionBookmarkShortcut(
        bookmarkKey(1, { metaKey: true }),
        queryClient
      )
    ).toBe(false)
    expect(useSessionBookmarksStore.getState().bookmarks).toEqual({})
  })
})

describe('toggleEphemeralPanelForShortcut', () => {
  beforeEach(() => {
    useEphemeralStore.setState({
      runs: {},
      dismissed: {},
      presetMenuOpen: false,
    })
    useChatStore.setState({
      activeWorktreeId: 'worktree-1',
      activeWorktreePath: '/tmp/wt',
      activeSessionIds: { 'worktree-1': 'session-1' },
      inputDrafts: {},
    })
    useUIStore.setState({
      sessionChatModalOpen: false,
      sessionChatModalWorktreeId: null,
    })
  })

  it('toggles a kept result closed and back open without starting a new run', () => {
    useEphemeralStore.setState({
      runs: {
        'session-1': {
          sessionId: 'session-1',
          prompt: 'red-team this',
          response: 'kept answer',
          status: 'done',
          startedAt: 1,
          updatedAt: 2,
        },
      },
    })

    expect(toggleEphemeralPanelForShortcut()).toBe(true)
    expect(useEphemeralStore.getState().dismissed['session-1']).toBe(true)
    expect(useEphemeralStore.getState().runs['session-1']?.response).toBe(
      'kept answer'
    )

    expect(toggleEphemeralPanelForShortcut()).toBe(true)
    expect(useEphemeralStore.getState().dismissed['session-1']).toBe(false)
    expect(useEphemeralStore.getState().runs['session-1']?.response).toBe(
      'kept answer'
    )
    expect(useEphemeralStore.getState().runs['session-1']?.status).toBe('done')
  })

  it('opens the preset menu when there is no kept result', () => {
    expect(toggleEphemeralPanelForShortcut()).toBe(true)
    expect(useEphemeralStore.getState().presetMenuOpen).toBe(true)
    expect(useEphemeralStore.getState().runs).toEqual({})
  })

  it('fires a composer draft as a new run instead of toggling', () => {
    useChatStore.setState({
      inputDrafts: { 'session-1': 'blind spots?' },
    })
    useEphemeralStore.setState({
      runs: {
        'session-1': {
          sessionId: 'session-1',
          prompt: 'old',
          response: 'old answer',
          status: 'done',
          startedAt: 1,
          updatedAt: 2,
        },
      },
      dismissed: { 'session-1': true },
    })

    expect(toggleEphemeralPanelForShortcut()).toBe(true)
    expect(useChatStore.getState().inputDrafts['session-1']).toBe('')
    expect(useEphemeralStore.getState().runs['session-1']).toMatchObject({
      prompt: 'blind spots?',
      status: 'loading',
    })
    expect(useEphemeralStore.getState().dismissed['session-1']).toBe(false)
  })
})

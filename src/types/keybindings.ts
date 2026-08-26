// Keybinding action identifiers - extensible for future shortcuts
import { isNativeApp } from '@/lib/environment'
import { isClientMacOS } from '@/lib/platform'

export type KeybindingAction =
  | 'focus_chat_input'
  | 'toggle_left_sidebar'
  | 'toggle_file_browser'
  | 'open_preferences'
  // [strajk-fork] Native-only shortcuts encyclopedia. See
  // xx-keyboard-cheatsheet.md. Default mod+/ (ChatGPT/Sheets); bare slash is
  // already canvas search.
  | 'open_keyboard_cheatsheet'
  | 'open_commit_modal'
  | 'open_git_diff'
  | 'execute_run'
  | 'open_in_modal'
  | 'open_magic_modal'
  | 'new_session'
  | 'open_new_session_modal'
  | 'next_session'
  | 'previous_session'
  | 'close_session_or_worktree'
  | 'new_worktree'
  | 'cycle_execution_mode'
  | 'approve_plan'
  | 'approve_plan_yolo'
  | 'approve_plan_clear_context'
  | 'approve_plan_clear_context_build'
  | 'approve_plan_worktree_build'
  | 'approve_plan_worktree_yolo'
  | 'open_plan'
  | 'open_steward'
  | 'restore_last_archived'
  | 'focus_canvas_search'
  | 'toggle_terminal'
  | 'toggle_browser'
  | 'toggle_session_label'
  | 'open_provider_dropdown'
  | 'open_model_dropdown'
  | 'open_thinking_dropdown'
  | 'open_unread_sessions'
  | 'toggle_active_session_unread'
  | 'open_saved_sessions'
  | 'toggle_active_session_saved'
  | 'cancel_prompt'
  | 'scroll_chat_up'
  | 'scroll_chat_down'
  | 'scroll_chat_up_medium'
  | 'scroll_chat_down_medium'
  | 'scroll_chat_up_small'
  | 'scroll_chat_down_small'
  // Home/End (Fn+← / Fn+→ on a MacBook) jump the transcript, not the caret.
  // PageUp/PageDown (Fn+↑ / Fn+↓) page-scroll it. Fields still get native
  // behavior because unmodified keys yield.
  | 'scroll_chat_to_start'
  | 'scroll_chat_to_end'
  | 'scroll_chat_page_up'
  | 'scroll_chat_page_down'
  // [strajk-fork] Jump to prev/next user-sent message. See
  // xx-chat-message-navigation.md.
  | 'jump_prev_user_message'
  | 'jump_next_user_message'
  // [strajk-fork] Jump to the last prose block of the latest assistant turn.
  // See xx-chat-message-navigation.md.
  | 'jump_last_assistant_text'
  // [strajk-fork] Ad-hoc conversation minimap overlay. See xx-chat-minimap.md.
  | 'open_chat_minimap'
  | 'open_github_dashboard'
  | 'open_quick_menu'
  | 'open_usage_dropdown'
  | 'search_chat'
  | 'toggle_zen_mode'
  | 'clear_session_context'
  | 'switch_model_haiku'
  | 'switch_model_sonnet'
  | 'switch_model_opus'
  | 'switch_mode_plan'
  | 'switch_mode_build'
  | 'switch_mode_yolo'
  | 'go_to_session'
  | 'rename_session'
  | 'regenerate_session_title'
  | 'navigate_back'
  | 'navigate_forward'
  | 'toggle_selected_sidebar_expanded'
  | 'toggle_all_worktrees_expanded'
  // [strajk-fork] Reveal active session in sidebar. See
  // xx-reveal-active-session-in-sidebar.md.
  | 'reveal_active_session_in_sidebar'
  | 'open_session_history'
  | 'toggle_session_scratchpad'
  | 'toggle_project_scratchpad'
  | 'open_scratchpad_browser'
  // [strajk-fork] Ephemeral (disposable) prompt. See xx-ephemeral-sessions.md.
  | 'toggle_ephemeral_panel'
  // [strajk-fork] Full-text search across session transcripts. See
  // xx-transcript-search.md.
  | 'search_session_transcripts'
  // [strajk-fork] Derived list of http(s) links in the current session.
  // See xx-session-references.md.
  | 'toggle_session_references'
  | 'open_ai_session_search' // [strajk-fork] AI session search palette

// Shortcut string format: "mod+key" where mod is Cmd on macOS native, Ctrl elsewhere.
// On macOS native, Control is a separate `ctrl` token (e.g. "ctrl+l", "mod+ctrl+;").
// Examples: "mod+l", "mod+shift+p", "ctrl+l", "mod+1"
export type ShortcutString = string

// Main keybindings record stored in preferences
export type KeybindingsMap = Record<string, ShortcutString>

// Display metadata for the settings UI
export interface KeybindingDefinition {
  action: KeybindingAction
  label: string
  description: string
  default_shortcut: ShortcutString
  category: 'navigation' | 'git' | 'chat'
}

// Default keybindings configuration
export const DEFAULT_KEYBINDINGS: KeybindingsMap = {
  focus_chat_input: 'mod+l',
  toggle_left_sidebar: 'mod+b',
  toggle_file_browser: 'mod+shift+b',
  open_preferences: 'mod+comma',
  open_keyboard_cheatsheet: 'mod+slash',
  open_commit_modal: 'mod+shift+c',
  open_git_diff: 'mod+g',
  execute_run: 'mod+r',
  open_in_modal: 'mod+o',
  open_magic_modal: 'mod+m',
  new_session: 'mod+t',
  open_new_session_modal: 'mod+shift+t',
  next_session: 'mod+alt+arrowright',
  previous_session: 'mod+alt+arrowleft',
  close_session_or_worktree: 'mod+w',
  new_worktree: 'mod+n',
  cycle_execution_mode: 'shift+tab',
  approve_plan: 'mod+enter',
  approve_plan_yolo: 'mod+y',
  approve_plan_clear_context: 'mod+shift+y',
  approve_plan_clear_context_build: 'mod+shift+enter',
  approve_plan_worktree_build: 'mod+alt+enter',
  approve_plan_worktree_yolo: 'mod+alt+y',
  open_plan: 'p',
  // [strajk-fork] Steward: suggest next steps. See xx-steward.md.
  open_steward: 'mod+shift+s',
  restore_last_archived: 'mod+shift+alt+t',
  focus_canvas_search: 'slash',
  toggle_terminal: 'mod+backquote',
  toggle_browser: 'mod+shift+backquote',
  toggle_session_label: 'mod+s',
  open_provider_dropdown: 'mod+shift+p',
  open_model_dropdown: 'mod+shift+m',
  open_thinking_dropdown: 'mod+shift+e',
  open_unread_sessions: 'mod+shift+f',
  toggle_active_session_unread: 'mod+shift+u',
  open_saved_sessions: 'mod+alt+b',
  toggle_active_session_saved: 'mod+alt+s',
  cancel_prompt: 'mod+alt+backspace',
  scroll_chat_up: 'mod+arrowup',
  scroll_chat_down: 'mod+arrowdown',
  scroll_chat_up_medium: 'mod+alt+arrowup',
  scroll_chat_down_medium: 'mod+alt+arrowdown',
  scroll_chat_up_small: 'arrowup',
  scroll_chat_down_small: 'arrowdown',
  scroll_chat_to_start: 'home',
  scroll_chat_to_end: 'end',
  scroll_chat_page_up: 'pageup',
  scroll_chat_page_down: 'pagedown',
  // [strajk-fork] Bracket pair mirrors navigate_back/forward (mod+[/]): adding
  // alt scopes the jump to within-session prompts. Deliberately NOT mod+alt+j/k
  // — those are the Chrome/Firefox DevTools console shortcuts and can't be
  // intercepted in web access. See xx-chat-message-navigation.md.
  jump_prev_user_message: 'mod+alt+bracketleft',
  jump_next_user_message: 'mod+alt+bracketright',
  // [strajk-fork] Cmd+Opt+\ — same mod+alt family as prev/next user message.
  // Lands on the last visible text part of the latest assistant reply (the
  // final prose after tool calls), best-effort. See xx-chat-message-navigation.md.
  jump_last_assistant_text: 'mod+alt+backslash',
  // [strajk-fork] Conversation overview. mod+alt+o (not mod+o — that's Open In,
  // and not mod+alt+m which sits next to Magic/Model). Browser-safe in web
  // access. See xx-chat-minimap.md.
  open_chat_minimap: 'mod+alt+o',
  open_github_dashboard: 'mod+shift+d',
  open_quick_menu: 'mod+period',
  open_usage_dropdown: 'mod+u',
  search_chat: 'mod+f',
  toggle_zen_mode: 'mod+shift+z',
  // Unbound by default: this wipes the current transcript in place, and
  // Cmd+Shift+K is too easy to hit by accident. Bind it in Settings if wanted.
  clear_session_context: '',
  switch_model_haiku: 'mod+semicolon',
  switch_model_sonnet: 'mod+quote',
  switch_model_opus: 'mod+backslash',
  // macOS Cmd+Ctrl + the switch_model keys. `ctrl` is not a distinct token
  // on Windows/Linux (both mods fold into `mod`), so rebind there if needed.
  switch_mode_plan: 'mod+ctrl+semicolon',
  switch_mode_build: 'mod+ctrl+quote',
  switch_mode_yolo: 'mod+ctrl+backslash',
  go_to_session: 'mod+p',
  rename_session: 'mod+e',
  regenerate_session_title: 'mod+alt+e',
  navigate_back: 'mod+bracketleft',
  navigate_forward: 'mod+bracketright',
  toggle_selected_sidebar_expanded: 'mod+alt+w',
  toggle_all_worktrees_expanded: 'mod+shift+w',
  // [strajk-fork] See xx-reveal-active-session-in-sidebar.md. mod+alt+r (not
  // mod+shift+r) to avoid clashing with the browser reload shortcut when Jean
  // runs in web access.
  reveal_active_session_in_sidebar: 'mod+alt+r',
  open_session_history: 'mod+shift+h',
  toggle_session_scratchpad: 'mod+j',
  toggle_project_scratchpad: 'mod+shift+j',
  // [STRAJK FORK] Global scratchpad list. Same J family as session
  // (mod+j) and project (mod+shift+j). Not mod+alt+j — that's the
  // Chrome/Firefox DevTools console shortcut and cannot be intercepted
  // in web access.
  open_scratchpad_browser: 'mod+shift+alt+j',
  // [strajk-fork] Cmd+D — fire a disposable ephemeral prompt from the composer,
  // or toggle the ephemeral result panel. See xx-ephemeral-sessions.md.
  toggle_ephemeral_panel: 'mod+d',
  // [strajk-fork] Cmd+Opt+F. mod+alt+f (not mod+f — that's the in-chat find, and
  // mod+shift+f is unread-sessions). mod+alt+* is browser-safe in web access.
  search_session_transcripts: 'mod+alt+f',
  toggle_session_references: 'mod+shift+l',
  // [strajk-fork] AI session search — a third P-chord alongside the existing
  // two: `mod+p` is the fuzzy go-to-session palette and `mod+shift+p` is the
  // provider dropdown, both left untouched. `mod+ctrl+p` is representable
  // (Cmd+Ctrl+P on macOS native) but easy to miss; this uses the free
  // `mod+alt+p` (Cmd/Ctrl+Alt+P) chord.
  open_ai_session_search: 'mod+alt+p',
}

// UI definitions for the settings pane
export const KEYBINDING_DEFINITIONS: KeybindingDefinition[] = [
  {
    action: 'focus_chat_input',
    label: 'Focus chat input',
    description: 'Move focus to the chat textarea',
    default_shortcut: 'mod+l',
    category: 'chat',
  },
  {
    action: 'toggle_left_sidebar',
    label: 'Toggle left sidebar',
    description: 'Show or hide the projects sidebar',
    default_shortcut: 'mod+b',
    category: 'navigation',
  },
  {
    action: 'toggle_file_browser',
    label: 'Toggle file browser',
    description: 'Show or hide the worktree file browser',
    default_shortcut: 'mod+shift+b',
    category: 'navigation',
  },
  {
    action: 'open_preferences',
    label: 'Open preferences',
    description: 'Open the preferences dialog',
    default_shortcut: 'mod+comma',
    category: 'navigation',
  },
  {
    // [strajk-fork] See xx-keyboard-cheatsheet.md. Native desktop only for now
    // — the overlay is a lookup card, not the Settings editor.
    action: 'open_keyboard_cheatsheet',
    label: 'Keyboard shortcuts',
    description:
      'Show every shortcut in a condensed overlay (native desktop only)',
    default_shortcut: 'mod+slash',
    category: 'navigation',
  },
  {
    action: 'open_commit_modal',
    label: 'Open commit modal',
    description: 'Open the git commit dialog',
    default_shortcut: 'mod+shift+c',
    category: 'git',
  },
  {
    action: 'open_git_diff',
    label: 'Open git diff',
    description: 'Open the git diff view for uncommitted changes',
    default_shortcut: 'mod+g',
    category: 'git',
  },
  {
    action: 'execute_run',
    label: 'Execute run',
    description: 'Start or stop the run script in current workspace',
    default_shortcut: 'mod+r',
    category: 'navigation',
  },
  {
    action: 'open_in_modal',
    label: 'Open in...',
    description: 'Open current worktree in editor, terminal, or finder',
    default_shortcut: 'mod+o',
    category: 'navigation',
  },
  {
    action: 'open_magic_modal',
    label: 'Magic commands',
    description: 'Open magic git commands menu',
    default_shortcut: 'mod+m',
    category: 'git',
  },
  {
    action: 'new_session',
    label: 'New session',
    description: 'Open the configured default new session',
    default_shortcut: 'mod+t',
    category: 'chat',
  },
  {
    action: 'open_new_session_modal',
    label: 'New session picker',
    description: 'Choose what to open for a new session',
    default_shortcut: 'mod+shift+t',
    category: 'chat',
  },
  {
    action: 'next_session',
    label: 'Next session',
    description: 'Switch to the next chat session',
    default_shortcut: 'mod+alt+arrowright',
    category: 'chat',
  },
  {
    action: 'previous_session',
    label: 'Previous session',
    description: 'Switch to the previous chat session',
    default_shortcut: 'mod+alt+arrowleft',
    category: 'chat',
  },
  {
    action: 'close_session_or_worktree',
    label: 'Close session',
    description:
      'Close the current session, or show project picker if last session',
    default_shortcut: 'mod+w',
    category: 'chat',
  },
  {
    action: 'cycle_execution_mode',
    label: 'Cycle execution mode',
    description: 'Cycle through Plan, Build, and Yolo modes',
    default_shortcut: 'shift+tab',
    category: 'chat',
  },
  {
    action: 'approve_plan',
    label: 'Approve plan',
    description: 'Approve the current plan in planning mode',
    default_shortcut: 'mod+enter',
    category: 'chat',
  },
  {
    action: 'approve_plan_yolo',
    label: 'Approve plan (YOLO)',
    description: 'Approve the current plan with YOLO mode',
    default_shortcut: 'mod+y',
    category: 'chat',
  },
  {
    action: 'approve_plan_clear_context',
    label: 'Clear context and yolo',
    description: 'Approve plan, clear context, and start a new yolo session',
    default_shortcut: 'mod+shift+y',
    category: 'chat',
  },
  {
    action: 'approve_plan_clear_context_build',
    label: 'Clear context and build',
    description: 'Approve plan, clear context, and start a new build session',
    default_shortcut: 'mod+shift+enter',
    category: 'chat',
  },
  {
    action: 'approve_plan_worktree_build',
    label: 'Worktree build',
    description: 'Approve plan and execute in a new worktree (build mode)',
    default_shortcut: 'mod+alt+enter',
    category: 'chat',
  },
  {
    action: 'approve_plan_worktree_yolo',
    label: 'Worktree yolo',
    description: 'Approve plan and execute in a new worktree (yolo mode)',
    default_shortcut: 'mod+alt+y',
    category: 'chat',
  },
  {
    action: 'open_plan',
    label: 'Open plan',
    description: 'Open the plan dialog for the selected session',
    default_shortcut: 'p',
    category: 'chat',
  },
  {
    // [strajk-fork] See xx-steward.md.
    action: 'open_steward',
    label: 'Steward',
    description: 'Suggest next steps for the current session',
    default_shortcut: 'mod+shift+s',
    category: 'chat',
  },

  {
    action: 'new_worktree',
    label: 'New worktree',
    description: 'Create a new worktree in the current project',
    default_shortcut: 'mod+n',
    category: 'navigation',
  },
  {
    action: 'restore_last_archived',
    label: 'Restore archived',
    description: 'Restore the most recently archived worktree or session',
    default_shortcut: 'mod+shift+alt+t',
    category: 'navigation',
  },
  {
    action: 'focus_canvas_search',
    label: 'Focus canvas search',
    description: 'Focus the search input on canvas views',
    default_shortcut: 'slash',
    category: 'navigation',
  },
  {
    action: 'toggle_terminal',
    label: 'Toggle terminal',
    description: 'Show or hide the terminal panel',
    default_shortcut: 'mod+backquote',
    category: 'chat',
  },
  {
    action: 'toggle_browser',
    label: 'Toggle browser',
    description: 'Show or hide the embedded browser side pane',
    default_shortcut: 'mod+shift+backquote',
    category: 'navigation',
  },
  {
    action: 'toggle_zen_mode',
    label: 'Toggle zen mode',
    description:
      'Full-screen the active session: hide session tabs and top chrome',
    default_shortcut: 'mod+shift+z',
    category: 'navigation',
  },
  {
    action: 'clear_session_context',
    label: 'Clear session context',
    description: 'Clear the current chat history and start with fresh context',
    default_shortcut: '',
    category: 'chat',
  },
  {
    action: 'toggle_session_label',
    label: 'Toggle label',
    description: 'Mark/unmark session with "Needs testing" label',
    default_shortcut: 'mod+s',
    category: 'chat',
  },
  {
    action: 'open_provider_dropdown',
    label: 'Open provider dropdown',
    description: 'Open the provider selector dropdown',
    default_shortcut: 'mod+shift+p',
    category: 'chat',
  },
  {
    action: 'open_model_dropdown',
    label: 'Open model dropdown',
    description: 'Open the model selector dropdown',
    default_shortcut: 'mod+shift+m',
    category: 'chat',
  },
  {
    action: 'open_thinking_dropdown',
    label: 'Open thinking dropdown',
    description: 'Open the thinking/effort level dropdown',
    default_shortcut: 'mod+shift+e',
    category: 'chat',
  },
  {
    action: 'open_unread_sessions',
    label: 'Finished sessions',
    description: 'Open the session picker on the finished/unread tab',
    default_shortcut: 'mod+shift+f',
    category: 'navigation',
  },
  {
    action: 'toggle_active_session_unread',
    label: 'Toggle read/unread',
    description: 'Mark the current actionable session read or unread',
    default_shortcut: 'mod+shift+u',
    category: 'chat',
  },
  {
    action: 'open_saved_sessions',
    label: 'Saved sessions',
    description: 'Open the session picker on the Saved tab',
    default_shortcut: 'mod+alt+b',
    category: 'navigation',
  },
  {
    action: 'toggle_active_session_saved',
    label: 'Toggle saved',
    description: 'Save the current session for later, or remove it from Saved',
    default_shortcut: 'mod+alt+s',
    category: 'chat',
  },
  {
    action: 'cancel_prompt',
    label: 'Cancel prompt',
    description: 'Cancel the running Claude process for the current session',
    default_shortcut: 'mod+alt+backspace',
    category: 'chat',
  },
  {
    action: 'scroll_chat_up',
    label: 'Scroll chat up',
    description: 'Scroll the chat message list up by one page',
    default_shortcut: 'mod+arrowup',
    category: 'chat',
  },
  {
    action: 'scroll_chat_down',
    label: 'Scroll chat down',
    description: 'Scroll the chat message list down by one page',
    default_shortcut: 'mod+arrowdown',
    category: 'chat',
  },
  {
    action: 'scroll_chat_up_medium',
    label: 'Scroll chat up (medium)',
    description: 'Scroll the chat message list up by a medium increment',
    default_shortcut: 'mod+alt+arrowup',
    category: 'chat',
  },
  {
    action: 'scroll_chat_down_medium',
    label: 'Scroll chat down (medium)',
    description: 'Scroll the chat message list down by a medium increment',
    default_shortcut: 'mod+alt+arrowdown',
    category: 'chat',
  },
  {
    action: 'scroll_chat_up_small',
    label: 'Scroll chat up (small)',
    description: 'Scroll the chat message list up by a small increment',
    default_shortcut: 'arrowup',
    category: 'chat',
  },
  {
    action: 'scroll_chat_down_small',
    label: 'Scroll chat down (small)',
    description: 'Scroll the chat message list down by a small increment',
    default_shortcut: 'arrowdown',
    category: 'chat',
  },
  {
    action: 'scroll_chat_to_start',
    label: 'Scroll chat to start',
    description:
      'Jump the chat transcript to the first message (Home, or Fn+← on a MacBook)',
    default_shortcut: 'home',
    category: 'chat',
  },
  {
    action: 'scroll_chat_to_end',
    label: 'Scroll chat to end',
    description:
      'Jump the chat transcript to the latest message (End, or Fn+→ on a MacBook)',
    default_shortcut: 'end',
    category: 'chat',
  },
  {
    action: 'scroll_chat_page_up',
    label: 'Scroll chat page up',
    description:
      'Scroll the chat transcript up by one page (Page Up, or Fn+↑ on a MacBook)',
    default_shortcut: 'pageup',
    category: 'chat',
  },
  {
    action: 'scroll_chat_page_down',
    label: 'Scroll chat page down',
    description:
      'Scroll the chat transcript down by one page (Page Down, or Fn+↓ on a MacBook)',
    default_shortcut: 'pagedown',
    category: 'chat',
  },
  {
    // [strajk-fork] See xx-chat-message-navigation.md.
    action: 'jump_prev_user_message',
    label: 'Previous user message',
    description: 'Jump to the previous user-sent message in the chat',
    default_shortcut: 'mod+alt+bracketleft',
    category: 'chat',
  },
  {
    // [strajk-fork] See xx-chat-message-navigation.md.
    action: 'jump_next_user_message',
    label: 'Next user message',
    description: 'Jump to the next user-sent message in the chat',
    default_shortcut: 'mod+alt+bracketright',
    category: 'chat',
  },
  {
    // [strajk-fork] See xx-chat-message-navigation.md.
    action: 'jump_last_assistant_text',
    label: 'Last assistant text',
    description:
      'Jump to the last prose block of the latest assistant reply (after tool calls)',
    default_shortcut: 'mod+alt+backslash',
    category: 'chat',
  },
  {
    // [strajk-fork] See xx-chat-minimap.md.
    action: 'open_chat_minimap',
    label: 'Conversation minimap',
    description:
      'Open a trimmed overview of the current conversation and jump to a prompt',
    default_shortcut: 'mod+alt+o',
    category: 'chat',
  },
  {
    action: 'open_github_dashboard',
    label: 'GitHub Dashboard',
    description:
      'Open the GitHub Dashboard (issues, PRs, security across all projects)',
    default_shortcut: 'mod+shift+d',
    category: 'navigation',
  },
  {
    action: 'open_quick_menu',
    label: 'Quick menu',
    description: 'Open the floating quick menu',
    default_shortcut: 'mod+period',
    category: 'navigation',
  },
  {
    action: 'open_usage_dropdown',
    label: 'Usage dropdown',
    description: 'Open the floating usage dropdown',
    default_shortcut: 'mod+u',
    category: 'navigation',
  },
  {
    action: 'search_chat',
    label: 'Search chat',
    description: 'Open in-chat text search (find in messages)',
    default_shortcut: 'mod+f',
    category: 'chat',
  },
  {
    action: 'switch_model_haiku',
    label: 'Switch to Haiku',
    description: 'Switch model to Haiku',
    default_shortcut: 'mod+semicolon',
    category: 'chat',
  },
  {
    action: 'switch_model_sonnet',
    label: 'Switch to Sonnet',
    description: 'Switch model to Sonnet',
    default_shortcut: 'mod+quote',
    category: 'chat',
  },
  {
    action: 'switch_model_opus',
    label: 'Switch to Opus',
    description: 'Switch model to Opus',
    default_shortcut: 'mod+backslash',
    category: 'chat',
  },
  {
    action: 'switch_mode_plan',
    label: 'Switch to Plan',
    description: 'Switch execution mode to Plan',
    default_shortcut: 'mod+ctrl+semicolon',
    category: 'chat',
  },
  {
    action: 'switch_mode_build',
    label: 'Switch to Build',
    description: 'Switch execution mode to Build',
    default_shortcut: 'mod+ctrl+quote',
    category: 'chat',
  },
  {
    action: 'switch_mode_yolo',
    label: 'Switch to Yolo',
    description: 'Switch execution mode to Yolo',
    default_shortcut: 'mod+ctrl+backslash',
    category: 'chat',
  },
  {
    action: 'go_to_session',
    label: 'Go to session',
    description: 'Fuzzy-search and jump to any session across all projects',
    default_shortcut: 'mod+p',
    category: 'navigation',
  },
  {
    action: 'rename_session',
    label: 'Rename session',
    description: 'Rename the current chat session',
    default_shortcut: 'mod+e',
    category: 'chat',
  },
  {
    action: 'regenerate_session_title',
    label: 'Regenerate session title',
    description: 'Use AI to generate a new title for the current session',
    default_shortcut: 'mod+alt+e',
    category: 'chat',
  },
  {
    action: 'navigate_back',
    label: 'Go back',
    description: 'Navigate to the previously viewed session',
    default_shortcut: 'mod+bracketleft',
    category: 'navigation',
  },
  {
    action: 'navigate_forward',
    label: 'Go forward',
    description: 'Navigate forward in session history',
    default_shortcut: 'mod+bracketright',
    category: 'navigation',
  },
  {
    action: 'toggle_selected_sidebar_expanded',
    label: 'Toggle selected sidebar item',
    description:
      'Expand or collapse the selected project or worktree session list',
    default_shortcut: 'mod+alt+w',
    category: 'navigation',
  },
  {
    action: 'toggle_all_worktrees_expanded',
    label: 'Toggle all worktrees',
    description: 'Expand or collapse all worktree session lists at once',
    default_shortcut: 'mod+shift+w',
    category: 'navigation',
  },
  {
    // [strajk-fork] See xx-reveal-active-session-in-sidebar.md.
    action: 'reveal_active_session_in_sidebar',
    label: 'Reveal active session in sidebar',
    description:
      'Expand, scroll to, and highlight the current session in the sidebar',
    default_shortcut: 'mod+alt+r',
    category: 'navigation',
  },
  {
    action: 'open_session_history',
    label: 'Session history',
    description:
      'View all sessions across all projects sorted by last activity',
    default_shortcut: 'mod+shift+h',
    category: 'navigation',
  },
  {
    action: 'toggle_session_scratchpad',
    label: 'Toggle session scratchpad',
    description:
      'Open/close a markdown scratchpad scoped to the current session',
    default_shortcut: 'mod+j',
    category: 'chat',
  },
  {
    action: 'toggle_project_scratchpad',
    label: 'Toggle project scratchpad',
    description:
      'Open/close a markdown scratchpad scoped to the current project',
    default_shortcut: 'mod+shift+j',
    category: 'chat',
  },
  {
    action: 'open_scratchpad_browser',
    label: 'Browse scratchpads',
    description:
      'View markdown notes from every session and project in one list',
    default_shortcut: 'mod+shift+alt+j',
    category: 'chat',
  },
  // [strajk-fork] See xx-ephemeral-sessions.md.
  {
    action: 'toggle_ephemeral_panel',
    label: 'Ephemeral prompt',
    description:
      'Fire a disposable, read-only prompt from the composer (or toggle the result panel)',
    default_shortcut: 'mod+d',
    category: 'chat',
  },
  // [strajk-fork] See xx-transcript-search.md.
  {
    action: 'search_session_transcripts',
    label: 'Search transcripts',
    description:
      'Full-text search across all session transcripts (find in transcripts)',
    default_shortcut: 'mod+alt+f',
    category: 'navigation',
  },
  {
    action: 'toggle_session_references',
    label: 'Toggle session references',
    description:
      'Open/close a list of http(s) links mentioned in the current session',
    default_shortcut: 'mod+shift+l',
    category: 'chat',
  },
  {
    // [strajk-fork] AI session search palette
    action: 'open_ai_session_search',
    label: 'AI session search',
    description: 'Find a session by describing what it was about (AI-ranked)',
    default_shortcut: 'mod+alt+p',
    category: 'navigation',
  },
]

// Helper to convert shortcut string to display format
export function formatShortcutDisplay(
  shortcut: ShortcutString | undefined | null,
  options?: { compact?: boolean }
): string {
  if (!shortcut) return ''

  // On macOS web, Cmd shortcuts are intercepted by the browser.
  // Ctrl+key already works (both map to "mod"), so show ⌃ instead of ⌘.
  const useMacCtrl = isClientMacOS && !isNativeApp()
  const compact = options?.compact === true
  // Compact encyclopedia: ⌘/ on Mac, Ctrl+/ on Windows. Spaced form stays
  // the default so Settings and tooltips don't change.
  const joiner = compact ? (isClientMacOS ? '' : '+') : ' + '

  return shortcut
    .split('+')
    .map(part => {
      switch (part) {
        case 'mod':
          return useMacCtrl ? '⌃' : isClientMacOS ? '⌘' : 'Ctrl'
        case 'ctrl':
          // Native macOS: Control. macOS web: Command (Control is already `mod`).
          return useMacCtrl ? '⌘' : isClientMacOS ? '⌃' : 'Ctrl'
        case 'shift':
          return isClientMacOS ? '⇧' : 'Shift'
        case 'alt':
          return isClientMacOS ? '⌥' : 'Alt'
        case 'comma':
          return ','
        case 'period':
          return '.'
        case 'arrowup':
          return '↑'
        case 'arrowdown':
          return '↓'
        case 'arrowleft':
          return '←'
        case 'arrowright':
          return '→'
        case 'home':
          return 'Home'
        case 'end':
          return 'End'
        case 'pageup':
          return 'Page Up'
        case 'pagedown':
          return 'Page Down'
        case 'slash':
          return '/'
        case 'bracketleft':
          return '['
        case 'bracketright':
          return ']'
        case 'backspace':
          return isClientMacOS ? '⌫' : 'Backspace'
        case 'enter':
          return isClientMacOS ? '↩' : 'Enter'
        case 'tab':
          return 'Tab'
        case 'escape':
          return 'Esc'
        case 'backquote':
          return '`'
        case 'semicolon':
          return ';'
        case 'quote':
          return "'"
        case 'backslash':
          return '\\'
        default:
          return part.toUpperCase()
      }
    })
    .join(joiner)
}

/**
 * Primary modifier for "mod" shortcuts.
 * - macOS native app: Command (metaKey) — Control is a distinct `ctrl` token
 *   so Ctrl+T does not match `mod+t` (issue #615) and can be bound on its own
 * - macOS web: Control (browser intercepts Cmd)
 * - Windows/Linux: Control
 */
export function isModKeyEvent(
  e: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey'>
): boolean {
  return isClientMacOS && isNativeApp() ? e.metaKey : e.ctrlKey
}

/**
 * Canonical modifier tokens for a keyboard event, in match order:
 * `mod`, then `ctrl` (macOS native Control, or Command in a web Cmd+Ctrl
 * chord), then `shift`, then `alt`.
 *
 * On macOS native, Command and Control are different keys. Encoding Control as
 * `mod` made the keybinding recorder show ⌘ and made Ctrl+letter unbindable.
 * Unbound Control chords still fail to match `mod+*` shortcuts, so they reach
 * terminals (issue #615).
 */
export function shortcutModifierTokens(
  e: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>
): string[] {
  const parts: string[] = []
  if (isClientMacOS) {
    if (isNativeApp()) {
      if (e.metaKey) parts.push('mod')
      if (e.ctrlKey) parts.push('ctrl')
    } else if (e.ctrlKey) {
      // macOS web: Control is `mod`. Command-only is left unmatched (not
      // `ctrl`) because the browser intercepts most Cmd chords. Command+Control
      // still emits `mod+ctrl` so switch-mode chords match.
      parts.push('mod')
      if (e.metaKey) parts.push('ctrl')
    }
  } else if (e.metaKey || e.ctrlKey) {
    parts.push('mod')
  }
  if (e.shiftKey) parts.push('shift')
  if (e.altKey) parts.push('alt')
  return parts
}

// Helper to parse keyboard event into shortcut string
export function eventToShortcutString(e: KeyboardEvent): ShortcutString | null {
  // Ignore modifier-only presses
  if (['Meta', 'Control', 'Alt', 'Shift'].includes(e.key)) {
    return null
  }

  const parts = shortcutModifierTokens(e)

  // Prefer physical key codes when possible so Option/Alt modified letters
  // on macOS (e.g. Alt+M -> µ, Alt+E -> Dead) still map to alt+m / alt+e.
  const keyFromCode = keyboardCodeToShortcutKey(e.code)
  if (keyFromCode) {
    parts.push(keyFromCode)
    return parts.join('+')
  }

  // Normalize key names
  let key = e.key.toLowerCase()
  if (key === ',') key = 'comma'
  if (key === '.') key = 'period'
  if (key === '/') key = 'slash'
  if (key === '\\') key = 'backslash'
  if (key === '[') key = 'bracketleft'
  if (key === ']') key = 'bracketright'
  if (key === ';') key = 'semicolon'
  if (key === "'") key = 'quote'
  if (key === '`') key = 'backquote'
  if (key === '-') key = 'minus'
  if (key === '=') key = 'equal'
  if (key === 'delete') key = 'backspace'

  parts.push(key)

  return parts.join('+')
}

function keyboardCodeToShortcutKey(code: string): string | null {
  if (code.startsWith('Key') && code.length === 4) {
    return code.slice(3).toLowerCase()
  }
  if (code.startsWith('Digit') && code.length === 6) {
    return code.slice(5)
  }

  switch (code) {
    case 'Comma':
      return 'comma'
    case 'Period':
      return 'period'
    case 'Slash':
      return 'slash'
    case 'Backslash':
      return 'backslash'
    case 'BracketLeft':
      return 'bracketleft'
    case 'BracketRight':
      return 'bracketright'
    case 'Semicolon':
      return 'semicolon'
    case 'Quote':
      return 'quote'
    case 'Backquote':
      return 'backquote'
    case 'Minus':
      return 'minus'
    case 'Equal':
      return 'equal'
    case 'ArrowUp':
      return 'arrowup'
    case 'ArrowDown':
      return 'arrowdown'
    case 'ArrowLeft':
      return 'arrowleft'
    case 'ArrowRight':
      return 'arrowright'
    case 'Home':
      return 'home'
    case 'End':
      return 'end'
    case 'PageUp':
      return 'pageup'
    case 'PageDown':
      return 'pagedown'
    case 'Enter':
      return 'enter'
    case 'Tab':
      return 'tab'
    case 'Escape':
      return 'escape'
    case 'Backspace':
      return 'backspace'
    case 'Delete':
      // Treat forward delete as backspace so mod+alt+delete also matches
      // cancel shortcuts across keyboard layouts/devices.
      return 'backspace'
    case 'Space':
      return 'space'
    default:
      return null
  }
}

// Helper to check if an event matches a shortcut string
export function eventMatchesShortcut(
  e: KeyboardEvent,
  shortcut: ShortcutString
): boolean {
  const eventShortcut = eventToShortcutString(e)
  return eventShortcut === shortcut
}

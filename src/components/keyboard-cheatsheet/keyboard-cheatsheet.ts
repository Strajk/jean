// [strajk-fork] Condensed shortcuts encyclopedia. See xx-keyboard-cheatsheet.md.
import {
  formatShortcutDisplay,
  KEYBINDING_DEFINITIONS,
  type KeybindingAction,
  type KeybindingDefinition,
  type KeybindingsMap,
} from '@/types/keybindings'

export const CHEATSHEET_CATEGORIES: {
  id: KeybindingDefinition['category']
  title: string
}[] = [
  { id: 'chat', title: 'Chat' },
  { id: 'navigation', title: 'Navigation' },
  { id: 'git', title: 'Git' },
]

export type CheatsheetSectionId =
  | 'sessions'
  | 'plan'
  | 'model'
  | 'transcript'
  | 'panels'
  | 'workspace'
  | 'worktrees'
  | 'find'
  | 'git'

export const CHEATSHEET_SECTIONS: {
  id: CheatsheetSectionId
  title: string
  category: KeybindingDefinition['category']
}[] = [
  { id: 'sessions', title: 'Sessions', category: 'chat' },
  { id: 'plan', title: 'Plan & modes', category: 'chat' },
  { id: 'model', title: 'Model', category: 'chat' },
  { id: 'transcript', title: 'Transcript', category: 'chat' },
  { id: 'panels', title: 'Panels', category: 'chat' },
  { id: 'workspace', title: 'Workspace', category: 'navigation' },
  { id: 'worktrees', title: 'Worktrees', category: 'navigation' },
  { id: 'find', title: 'Find & jump', category: 'navigation' },
  { id: 'git', title: 'Git', category: 'git' },
]

// Overlay-only subgroups. Settings still uses the coarse chat/nav/git
// buckets; assigning here means a new keybinding fails typecheck until it
// has a cheatsheet home.
export const CHEATSHEET_SECTION_BY_ACTION: Record<
  KeybindingAction,
  CheatsheetSectionId
> = {
  focus_chat_input: 'transcript',
  toggle_left_sidebar: 'workspace',
  toggle_file_browser: 'workspace',
  open_preferences: 'workspace',
  open_keyboard_cheatsheet: 'workspace',
  open_commit_modal: 'git',
  open_git_diff: 'git',
  execute_run: 'workspace',
  open_in_modal: 'workspace',
  open_magic_modal: 'git',
  new_session: 'sessions',
  open_new_session_modal: 'sessions',
  next_session: 'sessions',
  previous_session: 'sessions',
  close_session_or_worktree: 'sessions',
  new_worktree: 'worktrees',
  cycle_execution_mode: 'plan',
  approve_plan: 'plan',
  approve_plan_yolo: 'plan',
  approve_plan_clear_context: 'plan',
  approve_plan_clear_context_build: 'plan',
  approve_plan_worktree_build: 'plan',
  approve_plan_worktree_yolo: 'plan',
  open_plan: 'plan',
  open_steward: 'plan',
  restore_last_archived: 'worktrees',
  focus_canvas_search: 'find',
  toggle_terminal: 'panels',
  toggle_browser: 'workspace',
  toggle_session_label: 'sessions',
  open_provider_dropdown: 'model',
  open_model_dropdown: 'model',
  open_thinking_dropdown: 'model',
  open_unread_sessions: 'find',
  toggle_active_session_unread: 'sessions',
  open_saved_sessions: 'find',
  toggle_active_session_saved: 'sessions',
  cancel_prompt: 'sessions',
  scroll_chat_up: 'transcript',
  scroll_chat_down: 'transcript',
  scroll_chat_up_medium: 'transcript',
  scroll_chat_down_medium: 'transcript',
  scroll_chat_up_small: 'transcript',
  scroll_chat_down_small: 'transcript',
  scroll_chat_to_start: 'transcript',
  scroll_chat_to_end: 'transcript',
  scroll_chat_page_up: 'transcript',
  scroll_chat_page_down: 'transcript',
  jump_prev_user_message: 'transcript',
  jump_next_user_message: 'transcript',
  jump_last_assistant_text: 'transcript',
  open_chat_minimap: 'transcript',
  open_github_dashboard: 'find',
  open_quick_menu: 'workspace',
  open_usage_dropdown: 'workspace',
  search_chat: 'transcript',
  toggle_zen_mode: 'workspace',
  clear_session_context: 'sessions',
  switch_model_haiku: 'model',
  switch_model_sonnet: 'model',
  switch_model_opus: 'model',
  switch_mode_plan: 'plan',
  switch_mode_build: 'plan',
  switch_mode_yolo: 'plan',
  go_to_session: 'find',
  rename_session: 'sessions',
  regenerate_session_title: 'sessions',
  navigate_back: 'find',
  navigate_forward: 'find',
  toggle_selected_sidebar_expanded: 'worktrees',
  toggle_all_worktrees_expanded: 'worktrees',
  reveal_active_session_in_sidebar: 'worktrees',
  open_session_history: 'find',
  toggle_session_scratchpad: 'panels',
  toggle_project_scratchpad: 'panels',
  open_scratchpad_browser: 'panels',
  toggle_ephemeral_panel: 'panels',
  search_session_transcripts: 'find',
  toggle_session_references: 'panels',
  open_ai_session_search: 'find',
}

export interface CheatsheetRow {
  action: KeybindingAction
  label: string
  description: string
  category: KeybindingDefinition['category']
  sectionId: CheatsheetSectionId
  sectionTitle: string
  shortcut: string
  shortcutDisplay: string
}

export interface CheatsheetSectionGroup {
  id: CheatsheetSectionId
  title: string
  rows: CheatsheetRow[]
}

export interface CheatsheetCategoryGroup {
  id: KeybindingDefinition['category']
  title: string
  rows: CheatsheetRow[]
  sections: CheatsheetSectionGroup[]
}

export function buildCheatsheetRows(
  keybindings: KeybindingsMap
): CheatsheetRow[] {
  return KEYBINDING_DEFINITIONS.map(definition => {
    const shortcut = keybindings[definition.action] ?? ''
    const sectionId = CHEATSHEET_SECTION_BY_ACTION[definition.action]
    const section = CHEATSHEET_SECTIONS.find(item => item.id === sectionId)
    return {
      action: definition.action,
      label: definition.label,
      description: definition.description,
      category: definition.category,
      sectionId,
      sectionTitle: section?.title ?? sectionId,
      shortcut,
      shortcutDisplay: shortcut
        ? formatShortcutDisplay(shortcut, { compact: true })
        : '—',
    }
  }).sort((a, b) => {
    const categoryDelta =
      CHEATSHEET_CATEGORIES.findIndex(category => category.id === a.category) -
      CHEATSHEET_CATEGORIES.findIndex(category => category.id === b.category)
    if (categoryDelta !== 0) return categoryDelta
    const sectionDelta =
      CHEATSHEET_SECTIONS.findIndex(section => section.id === a.sectionId) -
      CHEATSHEET_SECTIONS.findIndex(section => section.id === b.sectionId)
    if (sectionDelta !== 0) return sectionDelta
    return a.label.localeCompare(b.label)
  })
}

export function filterCheatsheetRows(
  rows: CheatsheetRow[],
  query: string
): CheatsheetRow[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return rows
  return rows.filter(row => {
    const haystack = [
      row.label,
      row.description,
      row.action,
      row.shortcut,
      row.shortcutDisplay,
      row.category,
      row.sectionTitle,
    ]
      .join(' ')
      .toLowerCase()
    return haystack.includes(needle)
  })
}

export function groupCheatsheetRows(
  rows: CheatsheetRow[]
): CheatsheetCategoryGroup[] {
  return CHEATSHEET_CATEGORIES.map(category => {
    const categoryRows = rows.filter(row => row.category === category.id)
    const sections = CHEATSHEET_SECTIONS.filter(
      section => section.category === category.id
    )
      .map(section => ({
        id: section.id,
        title: section.title,
        rows: categoryRows.filter(row => row.sectionId === section.id),
      }))
      .filter(section => section.rows.length > 0)
    return {
      ...category,
      rows: categoryRows,
      sections,
    }
  }).filter(group => group.rows.length > 0)
}

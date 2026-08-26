import { describe, expect, it } from 'vitest'
import {
  DEFAULT_KEYBINDINGS,
  KEYBINDING_DEFINITIONS,
} from '@/types/keybindings'
import {
  buildCheatsheetRows,
  CHEATSHEET_CATEGORIES,
  CHEATSHEET_SECTION_BY_ACTION,
  CHEATSHEET_SECTIONS,
  filterCheatsheetRows,
  groupCheatsheetRows,
} from './keyboard-cheatsheet'

describe('keyboard cheatsheet rows', () => {
  it('includes every defined keybinding, including unbound ones', () => {
    const rows = buildCheatsheetRows(DEFAULT_KEYBINDINGS)
    expect(rows).toHaveLength(KEYBINDING_DEFINITIONS.length)
    expect(rows.map(row => row.action).sort()).toEqual(
      KEYBINDING_DEFINITIONS.map(definition => definition.action).sort()
    )
    const unbound = rows.find(row => row.action === 'clear_session_context')
    expect(unbound?.shortcutDisplay).toBe('—')
  })

  it('keeps overlay sections aligned with each action’s settings category', () => {
    for (const definition of KEYBINDING_DEFINITIONS) {
      const sectionId = CHEATSHEET_SECTION_BY_ACTION[definition.action]
      const section = CHEATSHEET_SECTIONS.find(item => item.id === sectionId)
      expect(section, definition.action).toBeDefined()
      expect(section?.category, definition.action).toBe(definition.category)
    }
  })

  it('groups into Chat, Navigation, and Git with subsections, without dropping rows', () => {
    const groups = groupCheatsheetRows(buildCheatsheetRows(DEFAULT_KEYBINDINGS))
    expect(groups.map(group => group.id)).toEqual(
      CHEATSHEET_CATEGORIES.map(category => category.id)
    )
    expect(groups.reduce((sum, group) => sum + group.rows.length, 0)).toBe(
      KEYBINDING_DEFINITIONS.length
    )
    expect(
      groups.reduce(
        (sum, group) =>
          sum +
          group.sections.reduce(
            (sectionSum, section) => sectionSum + section.rows.length,
            0
          ),
        0
      )
    ).toBe(KEYBINDING_DEFINITIONS.length)
    expect(
      groups
        .find(group => group.id === 'chat')
        ?.sections.map(section => section.id)
    ).toEqual(['sessions', 'plan', 'model', 'transcript', 'panels'])
  })

  it('filters by label, action, shortcut text, or section title', () => {
    const rows = buildCheatsheetRows(DEFAULT_KEYBINDINGS)
    expect(
      filterCheatsheetRows(rows, 'keyboard shortcuts').map(row => row.action)
    ).toEqual(['open_keyboard_cheatsheet'])
    expect(
      filterCheatsheetRows(rows, 'mod+slash').map(row => row.action)
    ).toEqual(['open_keyboard_cheatsheet'])
    expect(
      filterCheatsheetRows(rows, 'plan & modes').every(
        row => row.sectionId === 'plan'
      )
    ).toBe(true)
    expect(filterCheatsheetRows(rows, 'plan & modes').length).toBeGreaterThan(0)
    expect(filterCheatsheetRows(rows, 'no-such-shortcut')).toEqual([])
  })
})

import { describe, it, expect } from 'vitest'
import { EPHEMERAL_PRESETS } from './index'

// The presets are parsed from markdown at import time, so a typo in a .md file
// (missing frontmatter, dropped `hint:`) would otherwise only surface as a
// blank row in the ⚡ menu. These tests make the glob + parser fail loudly.
describe('EPHEMERAL_PRESETS', () => {
  it('loads every preset markdown file', () => {
    expect(EPHEMERAL_PRESETS.length).toBeGreaterThanOrEqual(8)
  })

  it('gives every preset a label, hint, and prompt', () => {
    for (const preset of EPHEMERAL_PRESETS) {
      expect(preset.label.length).toBeGreaterThan(0)
      expect(preset.hint.length).toBeGreaterThan(0)
      expect(preset.prompt.length).toBeGreaterThan(0)
      // Frontmatter must be stripped from the prompt actually sent to Grok.
      expect(preset.prompt).not.toContain('---')
      expect(preset.prompt).not.toContain('label:')
    }
  })

  it('keeps labels unique (they key the menu rows)', () => {
    const labels = EPHEMERAL_PRESETS.map(p => p.label)
    expect(new Set(labels).size).toBe(labels.length)
  })

  it('orders presets by filename prefix, not alphabetically by label', () => {
    expect(EPHEMERAL_PRESETS.at(0)?.label).toBe('Over-ambitious dev')
    expect(EPHEMERAL_PRESETS.at(-1)?.label).toBe('Where are we?')
  })
})

import { describe, expect, it } from 'vitest'
import {
  collapsedForkDisplayName,
  parentNameInList,
} from './session-fork-title'

describe('collapsedForkDisplayName', () => {
  it('keeps the full name when there is no parent', () => {
    expect(
      collapsedForkDisplayName('Camilla Verza check-in (fork)', null)
    ).toEqual({
      label: 'Camilla Verza check-in (fork)',
      fullName: 'Camilla Verza check-in (fork)',
      collapsed: false,
    })
  })

  it('collapses the default "{parent} (fork)" name', () => {
    expect(
      collapsedForkDisplayName(
        'Camilla Verza check-in (fork)',
        'Camilla Verza check-in'
      )
    ).toEqual({
      label: '↳ fork',
      fullName: 'Camilla Verza check-in (fork)',
      collapsed: true,
    })
  })

  it('collapses a dash/colon suffix after auto-rename', () => {
    expect(
      collapsedForkDisplayName(
        'Camilla Verza check-in — Slack link',
        'Camilla Verza check-in'
      ).label
    ).toBe('↳ Slack link')
    expect(
      collapsedForkDisplayName(
        'Camilla Verza check-in: Slack link',
        'Camilla Verza check-in'
      ).label
    ).toBe('↳ Slack link')
  })

  it('does not treat a shared prefix as a parent title', () => {
    expect(collapsedForkDisplayName('Football notes', 'Foo')).toEqual({
      label: 'Football notes',
      fullName: 'Football notes',
      collapsed: false,
    })
  })

  it('falls back to ↳ fork when the names are identical', () => {
    expect(collapsedForkDisplayName('Same', 'Same').label).toBe('↳ fork')
  })

  it('uses Untitled for empty names', () => {
    expect(collapsedForkDisplayName('  ', 'Parent').label).toBe('Untitled')
  })
})

describe('parentNameInList', () => {
  const sessions = [
    { id: 'parent', name: 'Camilla Verza check-in' },
    { id: 'child', name: 'Camilla Verza check-in (fork)' },
  ]

  it('returns the parent title when the parent is in this list', () => {
    expect(parentNameInList('parent', sessions)).toBe('Camilla Verza check-in')
  })

  it('returns undefined when the parent is archived / missing', () => {
    expect(parentNameInList('archived', sessions)).toBeUndefined()
    expect(parentNameInList(undefined, sessions)).toBeUndefined()
  })
})

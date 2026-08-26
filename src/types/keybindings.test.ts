import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_KEYBINDINGS,
  eventToShortcutString,
  formatShortcutDisplay,
  isModKeyEvent,
  KEYBINDING_DEFINITIONS,
  shortcutModifierTokens,
} from '@/types/keybindings'

const environmentMocks = vi.hoisted(() => ({
  isNativeApp: false,
}))

const platformMocks = vi.hoisted(() => ({
  isClientMacOS: false,
}))

vi.mock('@/lib/environment', () => ({
  isNativeApp: () => environmentMocks.isNativeApp,
}))

vi.mock('@/lib/platform', async importOriginal => {
  const actual = await importOriginal()
  return {
    ...(actual as object),
    get isClientMacOS() {
      return platformMocks.isClientMacOS
    },
  }
})

function keyboardKey(token: string): { key: string; code: string } {
  if (/^[a-z]$/.test(token)) {
    return { key: token, code: `Key${token.toUpperCase()}` }
  }
  if (/^[0-9]$/.test(token)) return { key: token, code: `Digit${token}` }

  const named: Record<string, { key: string; code: string }> = {
    comma: { key: ',', code: 'Comma' },
    period: { key: '.', code: 'Period' },
    slash: { key: '/', code: 'Slash' },
    backquote: { key: '`', code: 'Backquote' },
    enter: { key: 'Enter', code: 'Enter' },
    backspace: { key: 'Backspace', code: 'Backspace' },
    arrowup: { key: 'ArrowUp', code: 'ArrowUp' },
    arrowdown: { key: 'ArrowDown', code: 'ArrowDown' },
    arrowleft: { key: 'ArrowLeft', code: 'ArrowLeft' },
    arrowright: { key: 'ArrowRight', code: 'ArrowRight' },
    home: { key: 'Home', code: 'Home' },
    end: { key: 'End', code: 'End' },
    pageup: { key: 'PageUp', code: 'PageUp' },
    pagedown: { key: 'PageDown', code: 'PageDown' },
    // [strajk-fork] Tokens used by fork keybindings (direct model/mode shortcuts
    // and browser-style navigation history).
    semicolon: { key: ';', code: 'Semicolon' },
    quote: { key: "'", code: 'Quote' },
    backslash: { key: '\\', code: 'Backslash' },
    bracketleft: { key: '[', code: 'BracketLeft' },
    bracketright: { key: ']', code: 'BracketRight' },
  }
  const result = named[token]
  if (!result) throw new Error(`Missing keyboard test mapping for ${token}`)
  return result
}

function setPlatform(options: {
  isClientMacOS: boolean
  isNativeApp: boolean
}) {
  platformMocks.isClientMacOS = options.isClientMacOS
  environmentMocks.isNativeApp = options.isNativeApp
}

describe('eventToShortcutString', () => {
  afterEach(() => {
    setPlatform({ isClientMacOS: false, isNativeApp: false })
  })

  it('maps alt-modified letter keys using physical key code', () => {
    const modelEvent = new KeyboardEvent('keydown', {
      key: 'µ',
      code: 'KeyM',
      altKey: true,
    })
    const thinkingEvent = new KeyboardEvent('keydown', {
      key: 'Dead',
      code: 'KeyE',
      altKey: true,
    })

    expect(eventToShortcutString(modelEvent)).toBe('alt+m')
    expect(eventToShortcutString(thinkingEvent)).toBe('alt+e')
  })

  it('normalizes shifted punctuation via key code', () => {
    const slashEvent = new KeyboardEvent('keydown', {
      key: '?',
      code: 'Slash',
      shiftKey: true,
    })

    expect(eventToShortcutString(slashEvent)).toBe('shift+slash')
  })

  it('maps Home, End, PageUp, and PageDown from physical key codes', () => {
    expect(
      eventToShortcutString(
        new KeyboardEvent('keydown', { key: 'Home', code: 'Home' })
      )
    ).toBe('home')
    expect(
      eventToShortcutString(
        new KeyboardEvent('keydown', { key: 'End', code: 'End' })
      )
    ).toBe('end')
    expect(
      eventToShortcutString(
        new KeyboardEvent('keydown', { key: 'PageUp', code: 'PageUp' })
      )
    ).toBe('pageup')
    expect(
      eventToShortcutString(
        new KeyboardEvent('keydown', { key: 'PageDown', code: 'PageDown' })
      )
    ).toBe('pagedown')
  })

  it('falls back to key when code is not in the mapping', () => {
    const f5Event = new KeyboardEvent('keydown', {
      key: 'F5',
      code: 'F5',
    })

    expect(eventToShortcutString(f5Event)).toBe('f5')
  })

  it('normalizes delete keys to backspace for shortcut matching', () => {
    const deleteEvent = new KeyboardEvent('keydown', {
      key: 'Delete',
      code: 'Delete',
      ctrlKey: true,
      altKey: true,
    })

    expect(eventToShortcutString(deleteEvent)).toBe('mod+alt+backspace')
  })

  it('ignores modifier-only keys', () => {
    const altOnlyEvent = new KeyboardEvent('keydown', {
      key: 'Alt',
      code: 'AltLeft',
      altKey: true,
    })

    expect(eventToShortcutString(altOnlyEvent)).toBeNull()
  })

  it('matches every default mod shortcut with the platform mod key', () => {
    for (const shortcut of Object.values(DEFAULT_KEYBINDINGS)) {
      const parts = shortcut.split('+')
      if (!parts.includes('mod')) continue

      const keyToken = parts.at(-1)
      if (!keyToken) throw new Error(`Missing key in ${shortcut}`)
      const key = keyboardKey(keyToken)
      const modifiers = {
        shiftKey: parts.includes('shift'),
        altKey: parts.includes('alt'),
      }

      // [strajk-fork] `mod+ctrl+<key>` (switch_mode_*) is specifically Cmd+Ctrl
      // on macOS — eventToShortcutString only emits the ctrl part when it
      // detects macOS, so the plain Control-only variant can't reproduce it.
      if (parts.includes('ctrl')) {
        for (const isNative of [true, false]) {
          setPlatform({ isClientMacOS: true, isNativeApp: isNative })
          expect(
            eventToShortcutString(
              new KeyboardEvent('keydown', {
                ...key,
                ...modifiers,
                metaKey: true,
                ctrlKey: true,
              })
            ),
            `Cmd+Ctrl should match ${shortcut} (native=${isNative})`
          ).toBe(shortcut)
        }
        continue
      }

      // Non-mac: Control is the platform mod key.
      setPlatform({ isClientMacOS: false, isNativeApp: false })
      expect(
        eventToShortcutString(
          new KeyboardEvent('keydown', { ...key, ...modifiers, ctrlKey: true })
        ),
        `Control should match ${shortcut} on non-mac`
      ).toBe(shortcut)

      // macOS native: Command is the platform mod key. (On macOS *web*,
      // isModKeyEvent falls back to Control since the browser intercepts Cmd —
      // covered by the non-mac Control assertion above.)
      setPlatform({ isClientMacOS: true, isNativeApp: true })
      expect(
        eventToShortcutString(
          new KeyboardEvent('keydown', { ...key, ...modifiers, metaKey: true })
        ),
        `Command should match ${shortcut} on macOS native`
      ).toBe(shortcut)
    }
  })

  it('encodes Ctrl+digit as ctrl, not mod, on macOS native', () => {
    setPlatform({ isClientMacOS: true, isNativeApp: true })

    expect(
      eventToShortcutString(
        new KeyboardEvent('keydown', {
          key: '1',
          code: 'Digit1',
          ctrlKey: true,
        })
      )
    ).toBe('ctrl+1')
  })

  it('does not treat Control as mod on macOS native so Ctrl+T reaches the terminal (issue #615)', () => {
    setPlatform({ isClientMacOS: true, isNativeApp: true })

    const ctrlT = new KeyboardEvent('keydown', {
      key: 't',
      code: 'KeyT',
      ctrlKey: true,
    })
    const cmdT = new KeyboardEvent('keydown', {
      key: 't',
      code: 'KeyT',
      metaKey: true,
    })

    expect(isModKeyEvent(ctrlT)).toBe(false)
    expect(eventToShortcutString(ctrlT)).toBe('ctrl+t')
    expect(eventToShortcutString(ctrlT)).not.toBe('mod+t')

    expect(isModKeyEvent(cmdT)).toBe(true)
    expect(eventToShortcutString(cmdT)).toBe('mod+t')
  })

  it('records Control+letter as ctrl rather than cmd on macOS native', () => {
    setPlatform({ isClientMacOS: true, isNativeApp: true })

    const ctrlL = new KeyboardEvent('keydown', {
      key: 'l',
      code: 'KeyL',
      ctrlKey: true,
    })
    const cmdL = new KeyboardEvent('keydown', {
      key: 'l',
      code: 'KeyL',
      metaKey: true,
    })
    const cmdCtrlL = new KeyboardEvent('keydown', {
      key: 'l',
      code: 'KeyL',
      metaKey: true,
      ctrlKey: true,
    })

    expect(eventToShortcutString(ctrlL)).toBe('ctrl+l')
    expect(eventToShortcutString(cmdL)).toBe('mod+l')
    expect(eventToShortcutString(cmdCtrlL)).toBe('mod+ctrl+l')

    expect(
      shortcutModifierTokens({
        metaKey: false,
        ctrlKey: true,
        shiftKey: false,
        altKey: false,
      })
    ).toEqual(['ctrl'])
    expect(formatShortcutDisplay('ctrl+l')).toBe('⌃ + L')
    expect(formatShortcutDisplay('mod+l')).toBe('⌘ + L')
    expect(formatShortcutDisplay('mod+ctrl+semicolon')).toBe('⌘ + ⌃ + ;')
    expect(formatShortcutDisplay('mod+slash', { compact: true })).toBe('⌘/')
  })

  it('treats Control as mod on macOS web (browser intercepts Cmd)', () => {
    setPlatform({ isClientMacOS: true, isNativeApp: false })

    const ctrlT = new KeyboardEvent('keydown', {
      key: 't',
      code: 'KeyT',
      ctrlKey: true,
    })
    const cmdT = new KeyboardEvent('keydown', {
      key: 't',
      code: 'KeyT',
      metaKey: true,
    })
    const cmdCtrlSemicolon = new KeyboardEvent('keydown', {
      key: ';',
      code: 'Semicolon',
      metaKey: true,
      ctrlKey: true,
    })

    expect(isModKeyEvent(ctrlT)).toBe(true)
    expect(eventToShortcutString(ctrlT)).toBe('mod+t')

    // Command-only is the letter, not `mod` and not `ctrl`. Mapping it to
    // `ctrl` would make the recorder save Cmd+T as a Control chord, and
    // browsers still intercept Cmd+T / Cmd+L / Cmd+W.
    expect(isModKeyEvent(cmdT)).toBe(false)
    expect(eventToShortcutString(cmdT)).toBe('t')
    expect(eventToShortcutString(cmdT)).not.toBe('ctrl+t')

    expect(eventToShortcutString(cmdCtrlSemicolon)).toBe('mod+ctrl+semicolon')
    expect(formatShortcutDisplay('mod+ctrl+semicolon')).toBe('⌃ + ⌘ + ;')
    expect(formatShortcutDisplay('mod+t')).toBe('⌃ + T')
    expect(formatShortcutDisplay('mod+slash', { compact: true })).toBe('⌃/')
  })

  it('keeps the settings definitions aligned with every default shortcut', () => {
    const definitions = new Map(
      KEYBINDING_DEFINITIONS.map(definition => [
        definition.action,
        definition.default_shortcut,
      ])
    )

    expect(Object.fromEntries(definitions)).toEqual(DEFAULT_KEYBINDINGS)
  })
})

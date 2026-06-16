import { describe, expect, it } from 'vitest'
import {
  isModelCompatibleWithBackend,
  resolveCompatibleModelForBackend,
  resolveDefaultModelForBackend,
} from './session-defaults'
import type { AppPreferences } from '@/types/preferences'

const preferences = {
  selected_model: 'claude-sonnet-4-6[1m]',
  selected_codex_model: 'gpt-5.5-fast',
  selected_opencode_model: 'opencode/gpt-5.5',
  selected_cursor_model: 'cursor/auto',
  selected_commandcode_model: 'commandcode/deepseek/deepseek-v4-flash',
} as unknown as AppPreferences

describe('resolveDefaultModelForBackend', () => {
  it.each([
    ['claude', 'claude-opus-4-8[1m]'],
    ['codex', 'gpt-5.5'],
    ['opencode', 'opencode/gpt-5.5'],
    ['cursor', 'cursor/auto'],
  ] as const)(
    'falls back to the built-in %s default when no preference exists',
    (backend, expectedModel) => {
      expect(resolveDefaultModelForBackend(backend, {} as AppPreferences)).toBe(
        expectedModel
      )
    }
  )

  it('uses the Command Code model preference for Command Code sessions', () => {
    expect(resolveDefaultModelForBackend('commandcode', preferences)).toBe(
      'commandcode/deepseek/deepseek-v4-flash'
    )
  })

  it('falls back to CLI default when no Command Code model preference exists', () => {
    expect(
      resolveDefaultModelForBackend('commandcode', {} as AppPreferences)
    ).toBe('commandcode/default')
  })

  it('uses the first available PI provider model when the stored PI default is unavailable', () => {
    expect(
      resolveDefaultModelForBackend(
        'pi',
        { selected_pi_model: 'pi/sonnet' } as unknown as AppPreferences,
        [
          { value: 'pi/openai-codex/gpt-5.5', label: 'GPT 5.5' },
          { value: 'pi/openai-codex/gpt-5.4', label: 'GPT 5.4' },
        ]
      )
    ).toBe('pi/openai-codex/gpt-5.5')
  })

  it('keeps a stored PI model when it is available', () => {
    expect(
      resolveDefaultModelForBackend(
        'pi',
        {
          selected_pi_model: 'pi/openai-codex/gpt-5.4',
        } as unknown as AppPreferences,
        [
          { value: 'pi/openai-codex/gpt-5.5', label: 'GPT 5.5' },
          { value: 'pi/openai-codex/gpt-5.4', label: 'GPT 5.4' },
        ]
      )
    ).toBe('pi/openai-codex/gpt-5.4')
  })
})

describe('isModelCompatibleWithBackend', () => {
  it('treats Claude aliases as incompatible with Codex', () => {
    expect(isModelCompatibleWithBackend('codex', 'haiku')).toBe(false)
  })

  it('treats provider-prefixed stale models as incompatible with Codex', () => {
    expect(isModelCompatibleWithBackend('codex', 'opencode/gpt-5.5')).toBe(
      false
    )
  })

  it('treats raw GPT models as compatible with Codex', () => {
    expect(isModelCompatibleWithBackend('codex', 'gpt-5.5')).toBe(true)
  })
})

describe('resolveCompatibleModelForBackend', () => {
  it('falls back to the Codex preference for stale Claude aliases', () => {
    expect(
      resolveCompatibleModelForBackend('codex', 'haiku', preferences)
    ).toBe('gpt-5.5-fast')
  })

  it('falls back to the Codex preference for provider-prefixed stale models', () => {
    expect(
      resolveCompatibleModelForBackend('codex', 'opencode/gpt-5.5', preferences)
    ).toBe('gpt-5.5-fast')
  })

  it('keeps compatible Claude aliases for Claude backends', () => {
    expect(
      resolveCompatibleModelForBackend('claude', 'haiku', preferences)
    ).toBe('haiku')
  })
})

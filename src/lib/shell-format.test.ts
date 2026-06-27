import { beforeEach, describe, expect, it, vi } from 'vitest'

// The processor function returned by getProcessor — sh-syntax calls it as
// `proc(command, options)` and (with `print: true`) resolves to a string.
const processorMock = vi.fn()

// Stub the WASM init import so the test never touches the real ~770KB blob.
vi.mock('sh-syntax/main.wasm?init', () => ({ default: vi.fn() }))
vi.mock('sh-syntax', () => ({
  getProcessor: () => processorMock,
}))

import { formatShellCommand, preBreakShellOperators } from './shell-format'

describe('preBreakShellOperators', () => {
  it('breaks top-level &&, ||, and | operators onto new lines', () => {
    expect(preBreakShellOperators('a && b | c || d')).toBe('a &&\nb |\nc ||\nd')
  })

  it('does not break operators inside single or double quotes', () => {
    expect(preBreakShellOperators(`echo "a && b" | grep a`)).toBe(
      `echo "a && b" |\ngrep a`
    )
    expect(preBreakShellOperators(`echo 'x | y' && z`)).toBe(
      `echo 'x | y' &&\nz`
    )
  })

  it('does not break operators inside $(...) or backticks', () => {
    expect(preBreakShellOperators('foo $(bar && baz) | qux')).toBe(
      'foo $(bar && baz) |\nqux'
    )
    expect(preBreakShellOperators('foo `bar | baz` && qux')).toBe(
      'foo `bar | baz` &&\nqux'
    )
  })

  it('leaves redirections like 2>&1 and >| untouched', () => {
    expect(preBreakShellOperators('cmd 2>&1 | tee log')).toBe(
      'cmd 2>&1 |\ntee log'
    )
    expect(preBreakShellOperators('cmd >| file')).toBe('cmd >| file')
  })

  it('leaves a single command with no top-level operators unchanged', () => {
    const single = 'gh repo view --json owner,name --jq ".owner"'
    expect(preBreakShellOperators(single)).toBe(single)
  })
})

describe('formatShellCommand', () => {
  beforeEach(() => {
    processorMock.mockReset()
  })

  it('returns shfmt output with the trailing newline stripped', async () => {
    processorMock.mockResolvedValue('cd /foo\necho bar\n')
    expect(await formatShellCommand('cd /foo; echo bar')).toBe(
      'cd /foo\necho bar'
    )
  })

  it('pre-breaks operators before handing the command to shfmt', async () => {
    processorMock.mockResolvedValue('formatted\n')
    await formatShellCommand('a && b | c')
    expect(processorMock).toHaveBeenCalledWith(
      'a &&\nb |\nc',
      expect.objectContaining({ print: true })
    )
  })

  it('caches results so the WASM processor runs once per command', async () => {
    processorMock.mockResolvedValue('cmd\n')
    await formatShellCommand('cache-me; cmd')
    await formatShellCommand('cache-me; cmd')
    expect(processorMock).toHaveBeenCalledTimes(1)
  })

  it('falls back to the raw command when formatting throws', async () => {
    processorMock.mockRejectedValue(new Error('parse error'))
    const raw = 'definitely `not valid'
    expect(await formatShellCommand(raw)).toBe(raw)
  })
})

import { describe, expect, it } from 'vitest'
import { extractShellWrappedCommand } from './shell-command-display'

describe('extractShellWrappedCommand', () => {
  it('strips Codex zsh -lc wrappers from double-quoted commands', () => {
    expect(
      extractShellWrappedCommand('/bin/zsh -lc "git status --short"')
    ).toBe('git status --short')
  })

  it('strips Codex zsh -lc wrappers from single-quoted commands', () => {
    expect(
      extractShellWrappedCommand("/bin/zsh -lc 'pnpm run pkg:shared:build'")
    ).toBe('pnpm run pkg:shared:build')
  })

  it('preserves quoted heredoc bodies inside the extracted script', () => {
    const wrapped = `/bin/zsh -lc "python3 - <<'PY'\nprint('hi')\nPY"`

    expect(extractShellWrappedCommand(wrapped)).toBe(
      "python3 - <<'PY'\nprint('hi')\nPY"
    )
  })

  it('strips Windows PowerShell launcher paths from command display', () => {
    expect(
      extractShellWrappedCommand(
        'C:\\windows\\system32\\windowspowershell\\v1.0\\powershell.exe -NoProfile -Command "git status --short"'
      )
    ).toBe('git status --short')
  })

  it('strips pwsh -c wrappers from command display', () => {
    expect(extractShellWrappedCommand('pwsh -c "cargo test -p codex"')).toBe(
      'cargo test -p codex'
    )
  })

  it('leaves ordinary commands unchanged', () => {
    expect(extractShellWrappedCommand('pnpm test -- --run')).toBe(
      'pnpm test -- --run'
    )
  })
})

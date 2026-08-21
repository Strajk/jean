import { describe, expect, it } from 'vitest'
import {
  extractLeadingCd,
  extractShellWrappedCommand,
  findImportantShellCommands,
  formatImportantShellTitle,
  getCollapsedShellDisplay,
} from './shell-command-display'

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

describe('extractLeadingCd', () => {
  it('peels a leading absolute cd && off the command', () => {
    expect(
      extractLeadingCd(
        'cd /Users/strajk/dev/glkw/kiwiclaw--kiwiclaw && go build ./...'
      )
    ).toEqual({
      path: '/Users/strajk/dev/glkw/kiwiclaw--kiwiclaw',
      label: 'kiwiclaw--kiwiclaw',
      rest: 'go build ./...',
    })
  })

  it('peels a leading cd ; off the command', () => {
    expect(extractLeadingCd('cd /tmp/repo; echo hi')).toEqual({
      path: '/tmp/repo',
      label: 'repo',
      rest: 'echo hi',
    })
  })

  it('handles quoted paths with spaces', () => {
    expect(extractLeadingCd(`cd '/Users/me/My Project' && ls`)).toEqual({
      path: '/Users/me/My Project',
      label: 'My Project',
      rest: 'ls',
    })
  })

  it('handles double-quoted paths and optional cd flags', () => {
    expect(extractLeadingCd('cd -P -- "/tmp/foo bar" && pwd')).toEqual({
      path: '/tmp/foo bar',
      label: 'foo bar',
      rest: 'pwd',
    })
  })

  it('returns null for a bare cd with no following command', () => {
    expect(extractLeadingCd('cd /tmp/repo')).toBeNull()
    expect(extractLeadingCd('cd /tmp/repo &&')).toBeNull()
  })

  it('returns null when the command is not a leading cd', () => {
    expect(extractLeadingCd('go build ./...')).toBeNull()
    expect(extractLeadingCd('echo cd /tmp')).toBeNull()
    expect(extractLeadingCd('cowsay hello')).toBeNull()
  })

  it('does not treat cd . as a cwd chip', () => {
    expect(extractLeadingCd('cd . && ls')).toBeNull()
  })
})

describe('getCollapsedShellDisplay', () => {
  it('strips a Codex wrapper then lifts the leading cd', () => {
    expect(
      getCollapsedShellDisplay(
        '/bin/zsh -lc "cd /Users/strajk/dev/glkw/kiwiclaw--kiwiclaw && go build ./..."',
        true
      )
    ).toEqual({
      cwdLabel: 'kiwiclaw--kiwiclaw',
      cwdPath: '/Users/strajk/dev/glkw/kiwiclaw--kiwiclaw',
      command: 'go build ./...',
    })
  })

  it('returns the display command unchanged when there is no leading cd', () => {
    expect(getCollapsedShellDisplay('git status --short', true)).toEqual({
      command: 'git status --short',
    })
  })
})

describe('findImportantShellCommands', () => {
  it('finds git commit buried mid-script next to a heredoc', () => {
    const command = [
      'git add Snapzy/Features/Annotate/AnnotateState.swift &&',
      "git commit -m \"$(cat <<'EOF'",
      'feat(annotate): add curated text font picker',
      'EOF',
      ')" && git status --short',
    ].join('\n')

    expect(findImportantShellCommands(command)).toEqual(['commit'])
  })

  it('finds git push and rm -rf / rm -fr', () => {
    expect(findImportantShellCommands('git push origin main')).toEqual(['push'])
    expect(findImportantShellCommands('rm -rf dist')).toEqual(['rm'])
    expect(findImportantShellCommands('rm -fr /tmp/build')).toEqual(['rm'])
  })

  it('finds next/pnpm/npm dev, playwriter, and agent-browser', () => {
    expect(
      findImportantShellCommands('pnpm exec next dev --port 3000')
    ).toEqual(['dev'])
    expect(findImportantShellCommands('pnpm dev')).toEqual(['dev'])
    expect(findImportantShellCommands('npm run dev -- --port 3000')).toEqual([
      'dev',
    ])
    expect(findImportantShellCommands('yarn dev')).toEqual(['dev'])
    expect(findImportantShellCommands('bun run dev')).toEqual(['dev'])
    expect(findImportantShellCommands('playwriter -s 1 -e "return 1"')).toEqual(
      ['playwriter']
    )
    expect(
      findImportantShellCommands('AGENT_BROWSER_HEADED=1 agent-browser open')
    ).toEqual(['agent-browser'])
  })

  it('returns flags in command order and ignores ordinary git/build work', () => {
    expect(
      findImportantShellCommands(
        'rm -rf build && git commit -am wip && git push'
      )
    ).toEqual(['rm', 'commit', 'push'])
    expect(
      findImportantShellCommands('git status --short && go build ./...')
    ).toEqual([])
  })

  it('accepts a hit inside quoted text so a paste is not missed', () => {
    expect(findImportantShellCommands('echo "remember to git commit"')).toEqual(
      ['commit']
    )
  })

  it('formats a title from the matched flags', () => {
    expect(formatImportantShellTitle(['commit'])).toBe('Contains git commit')
    expect(formatImportantShellTitle(['commit', 'push'])).toBe(
      'Contains git commit and git push'
    )
    expect(formatImportantShellTitle(['rm', 'commit', 'push'])).toBe(
      'Contains rm -rf, git commit, and git push'
    )
  })
})

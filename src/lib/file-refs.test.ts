import { describe, expect, it } from 'vitest'
import {
  decidePathRefDiff,
  decidePathRefOpen,
  expandHomePrefix,
  inferHomeDir,
  parseHttpUrl,
  parsePathRef,
  resolvePathRef,
} from './file-refs'

describe('parseHttpUrl', () => {
  it('accepts http(s) tokens and peels trailing punctuation', () => {
    expect(parseHttpUrl('https://example.com/path')).toBe(
      'https://example.com/path'
    )
    expect(parseHttpUrl('http://example.com')).toBe('http://example.com')
    expect(parseHttpUrl('<https://example.com/foo.ts>')).toBe(
      'https://example.com/foo.ts'
    )
    expect(parseHttpUrl('https://en.wikipedia.org/wiki/Foo_(bar)')).toBe(
      'https://en.wikipedia.org/wiki/Foo_(bar)'
    )
    expect(parseHttpUrl('https://example.com).')).toBe('https://example.com')
    expect(parseHttpUrl('www.example.com')).toBe('https://www.example.com')
    expect(parseHttpUrl('www.example.com/docs')).toBe(
      'https://www.example.com/docs'
    )
    expect(parseHttpUrl('<www.example.com>')).toBe('https://www.example.com')
    expect(parseHttpUrl('www.example.com.')).toBe('https://www.example.com')
  })

  it('rejects non-http schemes and non-URLs', () => {
    expect(parseHttpUrl('javascript:alert(1)')).toBeNull()
    expect(parseHttpUrl('src/foo.ts')).toBeNull()
    expect(parseHttpUrl('github.com/org/repo')).toBeNull()
    expect(parseHttpUrl('www.foo')).toBeNull()
  })
})

describe('parsePathRef', () => {
  it('matches file-shaped tokens with optional line/range', () => {
    expect(parsePathRef('src/foo.ts')).toEqual({
      kind: 'file',
      path: 'src/foo.ts',
    })
    expect(parsePathRef('src/foo.ts:42')).toEqual({
      kind: 'file',
      path: 'src/foo.ts',
      line: 42,
    })
    expect(parsePathRef('`src/foo.ts:42-50`')).toEqual({
      kind: 'file',
      path: 'src/foo.ts',
      line: 42,
    })
  })

  it('ignores identifiers and relative extensionless paths', () => {
    expect(parsePathRef('useState')).toBeNull()
    expect(parsePathRef('console.log')).toBeNull()
    expect(parsePathRef('owner/repo')).toBeNull()
    expect(parsePathRef('src/components')).toBeNull()
    expect(parsePathRef('foo/')).toBeNull()
  })

  it('treats trailing slashes and home/absolute extensionless paths as folders', () => {
    expect(parsePathRef('src/components/')).toEqual({
      kind: 'folder',
      path: 'src/components',
    })
    expect(parsePathRef('~')).toEqual({ kind: 'folder', path: '~' })
    expect(
      parsePathRef('~/Library/Application Support/com.jean.desktop')
    ).toEqual({
      kind: 'folder',
      path: '~/Library/Application Support/com.jean.desktop',
    })
    expect(parsePathRef('/tmp/')).toEqual({ kind: 'folder', path: '/tmp' })
    expect(parsePathRef('/Users/tester/dev/jean')).toEqual({
      kind: 'folder',
      path: '/Users/tester/dev/jean',
    })
  })

  it('keeps extension-bearing home/absolute paths as files', () => {
    expect(parsePathRef('~/.config/snapzy/config.toml:12')).toEqual({
      kind: 'file',
      path: '~/.config/snapzy/config.toml',
      line: 12,
    })
    expect(parsePathRef('/abs/src/App.tsx')).toEqual({
      kind: 'file',
      path: '/abs/src/App.tsx',
    })
  })

  it('does not treat http(s) URLs as file paths', () => {
    expect(
      parsePathRef('https://github.com/org/repo/blob/main/src/foo.ts')
    ).toBeNull()
    expect(parsePathRef('www.example.com/src/foo.ts')).toBeNull()
  })
})

describe('resolvePathRef', () => {
  it('expands current-user home and leaves other-user tildes alone', () => {
    expect(expandHomePrefix('~/.config/a.toml', '/Users/tester')).toBe(
      '/Users/tester/.config/a.toml'
    )
    expect(resolvePathRef('~other/a.toml', '/proj', '/Users/tester')).toBe(
      '~other/a.toml'
    )
  })

  it('does not prefix absolute or home paths with the project', () => {
    expect(resolvePathRef('/abs/foo.ts', '/proj', '/Users/tester')).toBe(
      '/abs/foo.ts'
    )
    expect(resolvePathRef('src/foo.ts', '/proj', '/Users/tester')).toBe(
      '/proj/src/foo.ts'
    )
  })
})

describe('inferHomeDir', () => {
  it('prefers HOME and otherwise reads /Users or /home from a known root', () => {
    const prev = process.env.HOME
    delete process.env.HOME
    try {
      expect(inferHomeDir('/Users/tester/dev/jean')).toBe('/Users/tester')
      expect(inferHomeDir('/home/tester/src')).toBe('/home/tester')
    } finally {
      process.env.HOME = prev
    }
  })
})

describe('decidePathRefOpen', () => {
  const projectPath = '/Users/tester/dev/jean'
  const worktreePath = '/Users/tester/jean/jean/wt'

  it('opens relative and in-project files in the editor', () => {
    expect(
      decidePathRefOpen({
        text: 'src/foo.ts:8',
        projectPath,
        worktreePath,
        home: '/Users/tester',
      })
    ).toEqual({
      type: 'editor',
      path: '/Users/tester/dev/jean/src/foo.ts',
      line: 8,
    })

    expect(
      decidePathRefOpen({
        text: '/Users/tester/dev/jean/src/foo.ts',
        projectPath,
        worktreePath,
        home: '/Users/tester',
      })
    ).toEqual({
      type: 'editor',
      path: '/Users/tester/dev/jean/src/foo.ts',
    })

    expect(
      decidePathRefOpen({
        text: '~/dev/jean/src/foo.ts',
        projectPath,
        worktreePath,
        home: '/Users/tester',
      })
    ).toEqual({
      type: 'editor',
      path: '/Users/tester/dev/jean/src/foo.ts',
    })
  })

  it('reveals off-project files in Finder', () => {
    expect(
      decidePathRefOpen({
        text: '~/.config/snapzy/config.toml',
        projectPath,
        worktreePath,
        home: '/Users/tester',
      })
    ).toEqual({
      type: 'finder',
      path: '/Users/tester/.config/snapzy/config.toml',
      reveal: true,
    })

    expect(
      decidePathRefOpen({
        text: '/tmp/out.log',
        projectPath,
        worktreePath,
        home: '/Users/tester',
      })
    ).toEqual({
      type: 'finder',
      path: '/tmp/out.log',
      reveal: true,
    })
  })

  it('opens folders in Finder without revealing them', () => {
    expect(
      decidePathRefOpen({
        text: '~/Library/Application Support/com.jean.desktop',
        projectPath,
        worktreePath,
        home: '/Users/tester',
      })
    ).toEqual({
      type: 'finder',
      path: '/Users/tester/Library/Application Support/com.jean.desktop',
      reveal: false,
    })

    expect(
      decidePathRefOpen({
        text: 'src/components/',
        projectPath,
        worktreePath,
        home: '/Users/tester',
      })
    ).toEqual({
      type: 'finder',
      path: '/Users/tester/dev/jean/src/components',
      reveal: false,
    })
  })
})

describe('decidePathRefDiff', () => {
  it('only diffs files that resolve inside the worktree', () => {
    expect(
      decidePathRefDiff({
        text: 'src/App.tsx',
        worktreePath: '/abs/worktree',
        home: '/Users/tester',
      })
    ).toEqual({
      type: 'diff',
      path: '/abs/worktree/src/App.tsx',
      worktreePath: '/abs/worktree',
    })

    expect(
      decidePathRefDiff({
        text: '~/.config/snapzy/config.toml',
        worktreePath: '/abs/worktree',
        home: '/Users/tester',
      })
    ).toBeNull()

    expect(
      decidePathRefDiff({
        text: '~/Library/Application Support/com.jean.desktop',
        worktreePath: '/abs/worktree',
        home: '/Users/tester',
      })
    ).toBeNull()
  })
})

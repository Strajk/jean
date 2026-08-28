import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent } from '@/test/test-utils'
import { invoke } from '@/lib/transport'
import { openExternal } from '@/lib/platform'
import { Markdown } from './markdown'
import { useChatStore } from '@/store/chat-store'
import { useUIStore } from '@/store/ui-store'

// Partial mock: our fork's file-link tests need a controllable `invoke`, while
// upstream's image-path test relies on the real `convertFileSrc`. Keep everything
// else real so both suites can share this file.
vi.mock('@/lib/transport', async importOriginal => {
  const actual = (await importOriginal()) as Record<string, unknown>
  return {
    ...actual,
    invoke: vi.fn().mockResolvedValue(undefined),
  }
})

vi.mock('@/lib/platform', async importOriginal => {
  const actual = (await importOriginal()) as Record<string, unknown>
  return {
    ...actual,
    openExternal: vi.fn().mockResolvedValue(undefined),
  }
})

const invokeMock = vi.mocked(invoke)
const openExternalMock = vi.mocked(openExternal)

describe('Markdown', () => {
  it('opens relative file links in the active worktree viewer', () => {
    useChatStore.setState({ activeWorktreePath: '/repo/worktree' })
    useUIStore.getState().setViewingFilePath(null)

    render(<Markdown>{'[screenshot](coolify-sponsors.png)'}</Markdown>)
    fireEvent.click(screen.getByRole('link', { name: 'screenshot' }))

    expect(useUIStore.getState().viewingFilePath).toBe(
      '/repo/worktree/coolify-sponsors.png'
    )
  })

  it('preserves ordered-list start attributes from parsed markdown', () => {
    const { container } = render(
      <Markdown>{'1. First\n\nInterlude\n\n2. Second'}</Markdown>
    )

    const orderedLists = Array.from(container.querySelectorAll('ol'))

    expect(orderedLists).toHaveLength(2)
    expect(orderedLists[0]?.getAttribute('start')).toBeNull()
    expect(orderedLists[1]?.getAttribute('start')).toBe('2')
  })

  it('continues top-level numbering when 2nd-level bullets interrupt the list (issue #200)', () => {
    // LLMs often emit unindented sub-bullets and restart every parent at "1."
    const md = `1. **Define architecture**
- Pick default backend
- Decide on fallbacks

1. **Centralize resolution**
- Create helper
- Replace call sites

1. **Make migrations**
- Apply to all
- Ensure consistency`

    const { container } = render(<Markdown>{md}</Markdown>)

    const orderedLists = Array.from(container.querySelectorAll('ol'))
    // One continuous ordered list — browser markers are 1, 2, 3
    expect(orderedLists).toHaveLength(1)

    const topLevelItems = Array.from(orderedLists[0]?.children ?? []).filter(
      el => el.tagName === 'LI'
    )
    expect(topLevelItems).toHaveLength(3)

    // Each top-level item nests its bullet children
    for (const li of topLevelItems) {
      const nestedUl = li.querySelector(':scope > ul')
      expect(nestedUl).not.toBeNull()
      expect(nestedUl?.querySelectorAll(':scope > li').length).toBe(2)
    }

    expect(container.textContent).toContain('Define architecture')
    expect(container.textContent).toContain('Centralize resolution')
    expect(container.textContent).toContain('Make migrations')
  })

  it('keeps properly indented nested lists as a single ordered list', () => {
    const md = `1. First
   - a
   - b
2. Second
   - c
3. Third`

    const { container } = render(<Markdown>{md}</Markdown>)
    const orderedLists = Array.from(container.querySelectorAll('ol'))

    expect(orderedLists).toHaveLength(1)
    const topLevelItems = Array.from(orderedLists[0]?.children ?? []).filter(
      el => el.tagName === 'LI'
    )
    expect(topLevelItems).toHaveLength(3)
  })

  it('keeps list marker gutters inside the markdown box', () => {
    const { container } = render(
      <div className="overflow-x-hidden">
        <Markdown>{'1. First\n2. Second\n\n- Bullet'}</Markdown>
      </div>
    )

    const orderedList = container.querySelector('ol')
    const unorderedList = container.querySelector('ul')

    // Ordered lists need pl-8 so two-digit markers ("10.") are not clipped by
    // overflow-x-hidden ancestors (issue #542). Unordered bullets stay pl-6.
    expect(orderedList?.className).toContain('pl-8')
    expect(orderedList?.className).not.toContain('ml-6')
    expect(orderedList?.className).not.toMatch(/(?:^|\s)pl-6(?:\s|$)/)
    expect(unorderedList?.className).toContain('pl-6')
    expect(unorderedList?.className).not.toContain('ml-6')
  })

  it('uses a wide enough ordered-list gutter for double-digit markers (issue #542)', () => {
    const md = Array.from(
      { length: 12 },
      (_, i) => `${i + 1}. Item ${i + 1}`
    ).join('\n')

    const { container } = render(
      <div className="overflow-x-hidden">
        <Markdown>{md}</Markdown>
      </div>
    )

    const orderedList = container.querySelector('ol')

    expect(orderedList?.className).toContain('pl-8')
    expect(orderedList?.className).not.toMatch(/(?:^|\s)pl-6(?:\s|$)/)
    expect(screen.getByText('Item 10')).toBeInTheDocument()
    expect(screen.getByText('Item 11')).toBeInTheDocument()
    expect(screen.getByText('Item 12')).toBeInTheDocument()
  })

  it('uses a wider ordered-list gutter for tool-call markdown', () => {
    const { container } = render(
      <Markdown variant="tool-call">
        {
          '1. First\n2. Second\n3. Third\n4. Fourth\n5. Fifth\n6. Sixth\n7. Seventh\n8. Eighth\n9. Ninth\n10. Tenth\n11. Eleventh'
        }
      </Markdown>
    )

    const orderedList = container.querySelector('ol')

    expect(orderedList?.className).toContain('pl-8')
    expect(orderedList?.className).not.toMatch(/(?:^|\s)pl-6(?:\s|$)/)
    expect(screen.getByText('Tenth')).toBeInTheDocument()
    expect(screen.getByText('Eleventh')).toBeInTheDocument()
  })

  it('auto-completes incomplete markdown while streaming', () => {
    const { container } = render(
      <Markdown streaming>{'### Birds\n1. Sparrow\n2. Robin\n```ts'}</Markdown>
    )

    expect(container.querySelectorAll('ol')).toHaveLength(1)
    expect(container.querySelector('pre')).not.toBeNull()
  })

  it('renders raw HTML in completed messages', () => {
    const { container } = render(
      <Markdown>{'before <b>bold</b> after'}</Markdown>
    )

    expect(container.querySelector('b')).not.toBeNull()
    expect(container.querySelector('b')?.textContent).toBe('bold')
  })

  it('skips the rehype-raw HTML pass while streaming', () => {
    const { container } = render(
      <Markdown streaming>{'before <b>bold</b> after'}</Markdown>
    )

    expect(container.querySelector('b')).toBeNull()
    expect(container.textContent).toContain('<b>bold</b>')
  })

  it('converts app-data image paths into loadable file URLs', () => {
    const { container } = render(
      <Markdown>
        {
          '![Linear screenshot](</Users/me/Library/Application Support/com.jean.desktop/linear-context-images/ENG-123/image.png>)'
        }
      </Markdown>
    )

    const image = container.querySelector('img')

    expect(image?.getAttribute('src')).toBe(
      '/api/files/linear-context-images/ENG-123/image.png'
    )
  })

  it('preserves spaces from Grok-style word-boundary stream deltas', () => {
    const chunks = [
      "I'll",
      ' add',
      ' SQ',
      'Lite',
      ' backup',
      ' encryption',
      ' using',
      ' a',
      ' key',
      ' from',
      ' `.',
      'env',
      '`',
      ' (',
      'Bun',
      ' crypto',
      ',',
      ' no',
      ' `',
      'age',
      '`',
      ' dependency',
      ').',
      ' Checking',
      ' the',
      ' project',
    ]
    let acc = ''
    for (const c of chunks) {
      acc += c
      const { container } = render(<Markdown streaming>{acc}</Markdown>)
      const text = container.textContent ?? ''
      expect(text.includes("I'lladd")).toBe(false)
      if (acc.includes(' add')) {
        expect(text).toMatch(/I'll\s+add/)
      }
    }
    const { container } = render(<Markdown streaming>{acc}</Markdown>)
    expect(container.textContent).toContain("I'll add SQLite backup")
    expect(container.textContent).toContain('Bun crypto')
    expect(container.textContent).not.toContain('Buncrypto')
  })

  it('keeps mid-string spaces after remend when content ends with a single space', () => {
    // remend strips one trailing space for incomplete-markdown heuristics.
    // We restore it; HTML may still collapse the visual trailing space, but
    // mid-word spaces must remain so the next delta does not look glued on.
    const { container } = render(
      <Markdown streaming>{"I'll add SQLite "}</Markdown>
    )
    expect(container.textContent).toContain("I'll add SQLite")
    expect(container.textContent).not.toContain("I'lladd")
  })

  describe('file links in fenced code blocks', () => {
    beforeEach(() => {
      invokeMock.mockClear()
      openExternalMock.mockClear()
      useUIStore.getState().closeFileDiff()
    })

    it('opens a file-shaped token at its line on Cmd/Ctrl+click', () => {
      useChatStore.setState({
        activeWorktreeId: 'wt1',
        worktreePaths: { wt1: '/abs' },
      })
      invokeMock.mockClear()
      render(<Markdown>{'```bash\nls /abs/src/App.tsx:42\n```'}</Markdown>)

      const link = screen.getByText('/abs/src/App.tsx:42')
      fireEvent.click(link, { metaKey: true })

      expect(invokeMock).toHaveBeenCalledWith(
        'open_file_in_default_app',
        expect.objectContaining({ path: '/abs/src/App.tsx', line: 42 })
      )
    })

    it('does not open on a plain click (leaves selection alone)', () => {
      invokeMock.mockClear()
      render(<Markdown>{'```bash\nls /abs/src/App.tsx:42\n```'}</Markdown>)

      const link = screen.getByText('/abs/src/App.tsx:42')
      fireEvent.click(link)

      expect(invokeMock).not.toHaveBeenCalled()
    })

    it('opens the git diff on Option/Alt+click, resolved against the worktree', () => {
      useChatStore.setState({
        activeWorktreeId: 'wt1',
        worktreePaths: { wt1: '/abs/worktree' },
      })
      useUIStore.getState().closeFileDiff()
      invokeMock.mockClear()

      render(<Markdown>{'```bash\nedit src/App.tsx\n```'}</Markdown>)

      const link = screen.getByText('src/App.tsx')
      fireEvent.click(link, { altKey: true })

      // Diff resolves against the worktree (not the editor's canonical project
      // path) and routes through the global modal store, not open_file_in_default_app.
      expect(useUIStore.getState().fileDiffTarget).toEqual({
        filePath: '/abs/worktree/src/App.tsx',
        worktreePath: '/abs/worktree',
      })
      expect(invokeMock).not.toHaveBeenCalled()
    })

    it('does not linkify non-path tokens like commands', () => {
      render(
        <Markdown>{'```bash\necho useState && console.log\n```'}</Markdown>
      )

      // Plain command tokens are rendered as text, not clickable links.
      expect(screen.queryByText('useState')).toBeNull()
      expect(screen.queryByText('console.log')).toBeNull()
    })

    it('treats a fence without a language hint as a block', () => {
      useChatStore.setState({
        activeWorktreeId: 'wt1',
        worktreePaths: { wt1: '/abs' },
      })
      invokeMock.mockClear()
      render(<Markdown>{'```\ncat /abs/foo/bar.rs\n```'}</Markdown>)

      const link = screen.getByText('/abs/foo/bar.rs')
      fireEvent.click(link, { ctrlKey: true })

      expect(invokeMock).toHaveBeenCalledWith(
        'open_file_in_default_app',
        expect.objectContaining({ path: '/abs/foo/bar.rs' })
      )
    })

    it('reveals off-project ~/… files in Finder instead of the editor', () => {
      const prevHome = process.env.HOME
      process.env.HOME = '/Users/tester'
      try {
        useChatStore.setState({
          activeWorktreeId: 'wt1',
          worktreePaths: { wt1: '/abs/worktree' },
        })
        invokeMock.mockClear()

        render(
          <Markdown>
            {'```bash\ncat ~/.config/snapzy/config.toml:12\n```'}
          </Markdown>
        )

        fireEvent.click(screen.getByText('~/.config/snapzy/config.toml:12'), {
          metaKey: true,
        })

        expect(invokeMock).toHaveBeenCalledWith(
          'open_worktree_in_finder',
          expect.objectContaining({
            worktreePath: '/Users/tester/.config/snapzy/config.toml',
            reveal: true,
          })
        )
      } finally {
        process.env.HOME = prevHome
      }
    })

    it('does not open a git diff for off-project ~/… files', () => {
      const prevHome = process.env.HOME
      process.env.HOME = '/Users/tester'
      try {
        useChatStore.setState({
          activeWorktreeId: 'wt1',
          worktreePaths: { wt1: '/abs/worktree' },
        })
        useUIStore.getState().closeFileDiff()
        invokeMock.mockClear()

        render(
          <Markdown>
            {'```bash\nedit ~/.config/snapzy/config.toml\n```'}
          </Markdown>
        )

        fireEvent.click(screen.getByText('~/.config/snapzy/config.toml'), {
          altKey: true,
        })

        expect(useUIStore.getState().fileDiffTarget).toBeNull()
        expect(invokeMock).toHaveBeenCalledWith(
          'open_worktree_in_finder',
          expect.objectContaining({
            worktreePath: '/Users/tester/.config/snapzy/config.toml',
            reveal: true,
          })
        )
      } finally {
        process.env.HOME = prevHome
      }
    })

    it('opens an http(s) token in the browser on Cmd/Ctrl+click', () => {
      render(
        <Markdown>
          {
            '```bash\ncurl https://github.com/org/repo/blob/main/src/foo.ts\n```'
          }
        </Markdown>
      )

      fireEvent.click(
        screen.getByText('https://github.com/org/repo/blob/main/src/foo.ts'),
        { metaKey: true }
      )

      expect(openExternalMock).toHaveBeenCalledWith(
        'https://github.com/org/repo/blob/main/src/foo.ts'
      )
      expect(invokeMock).not.toHaveBeenCalled()
    })

    it('opens a www. token as https in the browser', () => {
      render(<Markdown>{'```text\nsee www.example.com/docs\n```'}</Markdown>)

      fireEvent.click(screen.getByText('www.example.com/docs'), {
        metaKey: true,
      })

      expect(openExternalMock).toHaveBeenCalledWith(
        'https://www.example.com/docs'
      )
      expect(invokeMock).not.toHaveBeenCalled()
    })

    it('does not open an http(s) token on a plain click', () => {
      render(
        <Markdown>{'```bash\ncurl https://example.com/path\n```'}</Markdown>
      )

      fireEvent.click(screen.getByText('https://example.com/path'))

      expect(openExternalMock).not.toHaveBeenCalled()
      expect(invokeMock).not.toHaveBeenCalled()
    })

    it('opens an extensionless home folder in Finder', () => {
      const prevHome = process.env.HOME
      process.env.HOME = '/Users/tester'
      try {
        invokeMock.mockClear()
        render(<Markdown>{'```bash\nls ~/Library/Logs\n```'}</Markdown>)

        fireEvent.click(screen.getByText('~/Library/Logs'), { metaKey: true })

        expect(invokeMock).toHaveBeenCalledWith(
          'open_worktree_in_finder',
          expect.objectContaining({
            worktreePath: '/Users/tester/Library/Logs',
            reveal: false,
          })
        )
      } finally {
        process.env.HOME = prevHome
      }
    })
  })

  describe('inline file refs', () => {
    it('opens an inline http(s) URL in the browser on a plain click', () => {
      openExternalMock.mockClear()
      invokeMock.mockClear()
      render(<Markdown>{'See `https://example.com/docs`.'}</Markdown>)

      fireEvent.click(screen.getByText('https://example.com/docs'))

      expect(openExternalMock).toHaveBeenCalledWith('https://example.com/docs')
      expect(invokeMock).not.toHaveBeenCalled()
    })

    it('opens an inline www. URL as https on a plain click', () => {
      openExternalMock.mockClear()
      invokeMock.mockClear()
      render(<Markdown>{'See `www.example.com`.'}</Markdown>)

      fireEvent.click(screen.getByText('www.example.com'))

      expect(openExternalMock).toHaveBeenCalledWith('https://www.example.com')
      expect(invokeMock).not.toHaveBeenCalled()
    })

    it('reveals off-project ~/… files in Finder on a plain click', () => {
      const prevHome = process.env.HOME
      process.env.HOME = '/Users/tester'
      try {
        invokeMock.mockClear()

        render(<Markdown>{'See `~/.config/snapzy/config.toml`.'}</Markdown>)

        fireEvent.click(screen.getByText('~/.config/snapzy/config.toml'))

        expect(invokeMock).toHaveBeenCalledWith(
          'open_worktree_in_finder',
          expect.objectContaining({
            worktreePath: '/Users/tester/.config/snapzy/config.toml',
            reveal: true,
          })
        )
      } finally {
        process.env.HOME = prevHome
      }
    })

    it('opens an inline home folder with spaces in Finder', () => {
      const prevHome = process.env.HOME
      process.env.HOME = '/Users/tester'
      try {
        invokeMock.mockClear()
        render(
          <Markdown>
            {'See `~/Library/Application Support/com.jean.desktop`.'}
          </Markdown>
        )
        fireEvent.click(
          screen.getByText('~/Library/Application Support/com.jean.desktop')
        )

        expect(invokeMock).toHaveBeenCalledWith(
          'open_worktree_in_finder',
          expect.objectContaining({
            worktreePath:
              '/Users/tester/Library/Application Support/com.jean.desktop',
            reveal: false,
          })
        )
      } finally {
        process.env.HOME = prevHome
      }
    })

    it('opens a trailing-slash folder in Finder', () => {
      useChatStore.setState({
        activeWorktreeId: 'wt1',
        worktreePaths: { wt1: '/abs/worktree' },
      })
      invokeMock.mockClear()

      render(<Markdown>{'Look in `src/components/`.'}</Markdown>)
      fireEvent.click(screen.getByText('src/components/'))

      expect(invokeMock).toHaveBeenCalledWith(
        'open_worktree_in_finder',
        expect.objectContaining({
          worktreePath: '/abs/worktree/src/components',
          reveal: false,
        })
      )
    })
  })

  describe('mermaid diagrams', () => {
    const DIAGRAM = '```mermaid\nflowchart TD\n  A --> B\n```'

    it('routes a mermaid fence to the diagram block', async () => {
      render(<Markdown>{DIAGRAM}</Markdown>)

      // The diagram block replaces the code-block chrome entirely (its own
      // toolbar offers source / expand / copy / export once rendered).
      expect(
        await screen.findByLabelText('Copy diagram source')
      ).toBeInTheDocument()
      expect(await screen.findByLabelText('Copy PNG')).toBeInTheDocument()
      expect(screen.queryByLabelText('Copy code')).toBeNull()
      expect(screen.queryByText('mermaid')).toBeNull()
    })

    it('syntax-highlights mermaid source when toggled', async () => {
      render(<Markdown>{DIAGRAM}</Markdown>)

      fireEvent.click(await screen.findByLabelText('Show source'))

      expect(await screen.findByText(/flowchart/)).toBeInTheDocument()
    })

    it('shrink-wraps the diagram card to the SVG', async () => {
      render(<Markdown>{DIAGRAM}</Markdown>)

      const copy = await screen.findByLabelText('Copy diagram source')
      const card = copy.closest('.w-fit')
      expect(card).not.toBeNull()
      expect(card).toHaveClass('max-w-full')
    })

    it('keeps mermaid as a plain code block while streaming', () => {
      // Streaming markdown is auto-closed for display, so a half-emitted diagram
      // parses as complete every frame — rendering it would flicker.
      render(<Markdown streaming>{DIAGRAM}</Markdown>)

      expect(screen.getByLabelText('Copy code')).toBeInTheDocument()
      expect(screen.queryByLabelText('Copy diagram source')).toBeNull()
    })

    it('leaves other languages on the code-block path', () => {
      render(<Markdown>{'```ts\nconst a = 1\n```'}</Markdown>)

      expect(screen.getByLabelText('Copy code')).toBeInTheDocument()
      expect(screen.queryByLabelText('Copy diagram source')).toBeNull()
    })
  })

  describe('user prompts', () => {
    it('renders emphasis, lists, and hard line breaks', () => {
      const { container } = render(
        <Markdown variant="user" breaks>
          {'please fix **foo**\nand also bar\n\n- one\n- two'}
        </Markdown>
      )

      expect(screen.getByText('foo').tagName).toBe('STRONG')
      expect(container.querySelector('br')).not.toBeNull()
      const items = container.querySelectorAll('li')
      expect(items).toHaveLength(2)
      expect(items[0]).toHaveTextContent('one')
      expect(items[1]).toHaveTextContent('two')
    })

    it('does not turn single newlines into breaks unless breaks is set', () => {
      const { container } = render(
        <Markdown variant="user">{'please fix foo\nand also bar'}</Markdown>
      )

      expect(container.querySelector('br')).toBeNull()
      expect(container.textContent).toMatch(/please fix foo\s+and also bar/)
    })

    it('styles inline code with a currentColor tint instead of muted chips', () => {
      const { container } = render(
        <Markdown variant="user">{'see `dispatchTripUpdate` please'}</Markdown>
      )

      const code = container.querySelector('code')
      expect(code).toHaveTextContent('dispatchTripUpdate')
      expect(code?.className).toContain('bg-current/10')
      expect(code?.className).not.toContain('bg-muted')
    })
  })
})

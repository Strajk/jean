import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent } from '@/test/test-utils'
import { invoke } from '@/lib/transport'
import { useChatStore } from '@/store/chat-store'
import { useUIStore } from '@/store/ui-store'
import { Markdown } from './markdown'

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

const invokeMock = vi.mocked(invoke)

describe('Markdown', () => {
  it('preserves ordered-list start attributes from parsed markdown', () => {
    const { container } = render(
      <Markdown>{'1. First\n\nInterlude\n\n2. Second'}</Markdown>
    )

    const orderedLists = Array.from(container.querySelectorAll('ol'))

    expect(orderedLists).toHaveLength(2)
    expect(orderedLists[0]?.getAttribute('start')).toBeNull()
    expect(orderedLists[1]?.getAttribute('start')).toBe('2')
  })

  it('keeps list marker gutters inside the markdown box', () => {
    const { container } = render(
      <div className="overflow-x-hidden">
        <Markdown>{'1. First\n2. Second\n\n- Bullet'}</Markdown>
      </div>
    )

    const orderedList = container.querySelector('ol')
    const unorderedList = container.querySelector('ul')

    expect(orderedList?.className).toContain('pl-6')
    expect(orderedList?.className).not.toContain('ml-6')
    expect(unorderedList?.className).toContain('pl-6')
    expect(unorderedList?.className).not.toContain('ml-6')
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
    expect(orderedList?.className).not.toContain('pl-6')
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

  describe('file links in fenced code blocks', () => {
    beforeEach(() => {
      invokeMock.mockClear()
      useUIStore.getState().closeFileDiff()
    })

    it('opens a file-shaped token at its line on Cmd/Ctrl+click', () => {
      invokeMock.mockClear()
      render(
        <Markdown>{'```bash\nls /abs/src/App.tsx:42\n```'}</Markdown>
      )

      const link = screen.getByText('/abs/src/App.tsx:42')
      fireEvent.click(link, { metaKey: true })

      expect(invokeMock).toHaveBeenCalledWith(
        'open_file_in_default_app',
        expect.objectContaining({ path: '/abs/src/App.tsx', line: 42 })
      )
    })

    it('does not open on a plain click (leaves selection alone)', () => {
      invokeMock.mockClear()
      render(
        <Markdown>{'```bash\nls /abs/src/App.tsx:42\n```'}</Markdown>
      )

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
      invokeMock.mockClear()
      render(<Markdown>{'```\ncat /abs/foo/bar.rs\n```'}</Markdown>)

      const link = screen.getByText('/abs/foo/bar.rs')
      fireEvent.click(link, { ctrlKey: true })

      expect(invokeMock).toHaveBeenCalledWith(
        'open_file_in_default_app',
        expect.objectContaining({ path: '/abs/foo/bar.rs' })
      )
    })
  })
})

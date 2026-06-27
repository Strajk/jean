import { fireEvent, render, screen } from '@/test/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { StackedGroup, ToolCallInline } from './ToolCallInline'
import type { ComponentProps } from 'react'
import type * as InlineFileDiffModule from './InlineFileDiff'
import type { ToolCall } from '@/types/chat'
import { resetToolCallExpansionStateForTests } from './tool-call-expansion-state'

const inlineFileDiffProps = vi.hoisted(() => [] as Record<string, unknown>[])
const preferenceState = vi.hoisted(() => ({
  data: undefined as
    | {
        expand_tool_calls_by_default?: boolean
        simplify_shell_tool_commands?: boolean
      }
    | undefined,
}))
type InlineFileDiffProps = ComponentProps<
  typeof InlineFileDiffModule.InlineFileDiff
>

vi.mock('@/services/preferences', () => ({
  usePreferences: () => ({ data: preferenceState.data }),
}))

vi.mock('./InlineFileDiff', async importOriginal => {
  const actual = (await importOriginal()) as typeof InlineFileDiffModule

  return {
    ...actual,
    InlineFileDiff: (props: InlineFileDiffProps) => {
      inlineFileDiffProps.push(props as unknown as Record<string, unknown>)
      return actual.InlineFileDiff(props)
    },
  }
})

describe('ToolCallInline', () => {
  beforeEach(() => {
    inlineFileDiffProps.length = 0
    preferenceState.data = undefined
    resetToolCallExpansionStateForTests()
  })

  it('keeps a user-opened tool expanded when another tool turns it into a stacked group', () => {
    const firstTool: ToolCall = {
      id: 'tool-expansion-first',
      name: 'Read',
      input: { file_path: '/tmp/first.ts' },
      output: 'first output',
    }
    const secondTool: ToolCall = {
      id: 'tool-expansion-second',
      name: 'Bash',
      input: { command: 'echo hi' },
      output: 'hi',
    }

    const { rerender } = render(<ToolCallInline toolCall={firstTool} />)

    fireEvent.click(screen.getByRole('button'))
    expect(screen.getByText('Path: /tmp/first.ts')).toBeVisible()

    rerender(
      <StackedGroup
        items={[
          { type: 'tool', tool: firstTool },
          { type: 'tool', tool: secondTool },
        ]}
      />
    )

    expect(screen.getByRole('button', { name: /2 tools/i })).toBeVisible()
    expect(screen.getByText('first.ts')).toBeVisible()
    expect(screen.getByText('echo hi')).toBeVisible()
  })

  it('keeps a user-opened tool expanded across unmount/remount during streaming completion', () => {
    const toolCall: ToolCall = {
      id: 'tool-expansion-remount',
      name: 'Read',
      input: { file_path: '/tmp/remount.ts' },
      output: 'done',
    }

    const { unmount } = render(<ToolCallInline toolCall={toolCall} />)

    fireEvent.click(screen.getByRole('button'))
    expect(screen.getByText('Path: /tmp/remount.ts')).toBeVisible()

    unmount()
    render(<ToolCallInline toolCall={toolCall} />)

    expect(screen.getByText('Path: /tmp/remount.ts')).toBeVisible()
  })

  it('simplifies Codex shell-wrapped Bash commands by default', () => {
    render(
      <ToolCallInline
        toolCall={{
          id: 'tool-shell-wrapper-1',
          name: 'Bash',
          input: { command: '/bin/zsh -lc "git status --short"' },
        }}
      />
    )

    expect(screen.getByText('git status --short')).toBeInTheDocument()
    expect(screen.queryByText(/\/bin\/zsh -lc/)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button'))
    // Expanded (pretty-printed) view shows the simplified script — it now appears
    // in both the collapsed detail pill and the expanded body — and never the raw
    // `/bin/zsh -lc` wrapper. (The expanded view no longer prefixes a `$ ` prompt
    // since the pretty-print/shfmt highlighter replaced the old plain rendering.)
    expect(screen.getAllByText('git status --short').length).toBeGreaterThan(0)
    expect(screen.queryByText(/\/bin\/zsh -lc/)).not.toBeInTheDocument()
  })

  it('can show raw shell-wrapped Bash commands when simplification is disabled', () => {
    preferenceState.data = { simplify_shell_tool_commands: false }

    render(
      <ToolCallInline
        toolCall={{
          id: 'tool-shell-wrapper-raw',
          name: 'Bash',
          input: { command: '/bin/zsh -lc "git status --short"' },
        }}
      />
    )

    expect(
      screen.getByText('/bin/zsh -lc "git status --short"')
    ).toBeInTheDocument()
  })

  it('renders Cursor EnterPlanMode instructions', () => {
    render(
      <ToolCallInline
        toolCall={{
          id: 'tool-enter-plan-1',
          name: 'EnterPlanMode',
          input: {
            title: 'Plan mode instructions',
            instructions: [
              'Read/analyze only; do not write, edit, or create files.',
              'Do not run mutating commands.',
            ],
          },
        }}
      />
    )

    expect(screen.getByText('Entered plan mode')).toBeInTheDocument()
    expect(
      screen.getByText('Read-only analysis instructions')
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button'))

    expect(screen.getByText('Plan mode instructions:')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Read/analyze only; do not write, edit, or create files.'
      )
    ).toBeInTheDocument()
    expect(
      screen.getByText('Do not run mutating commands.')
    ).toBeInTheDocument()
  })

  it('renders OpenCode ToolSearch calls without the unhandled fallback', () => {
    render(
      <ToolCallInline
        toolCall={{
          id: 'tool-1',
          name: 'ToolSearch',
          input: {
            query: 'selectExitPlanMode',
            max_results: 1,
          },
        }}
      />
    )

    expect(screen.getByText('Tool Search')).toBeInTheDocument()
    expect(screen.getByText('selectExitPlanMode')).toBeInTheDocument()
    expect(screen.queryByText(/unhandled tool/i)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button'))

    const expandedContent = screen.getByText((_, element) =>
      Boolean(
        element?.classList.contains('whitespace-pre-wrap') &&
        element.textContent === 'Query: selectExitPlanMode\nMax results: 1'
      )
    )

    expect(expandedContent).toBeInTheDocument()
  })

  it('renders Command Code read_file calls as file reads', () => {
    render(
      <ToolCallInline
        toolCall={{
          id: 'tool-commandcode-read-1',
          name: 'read_file',
          input: {
            absolutePath: '/Users/example/project/package.json',
            limit: 20,
          },
        }}
      />
    )

    expect(screen.getByText('Read 20 lines')).toBeInTheDocument()
    expect(screen.getByText('package.json')).toBeInTheDocument()
    expect(screen.queryByText(/unhandled tool/i)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button'))

    expect(
      screen.getByText((_, element) =>
        Boolean(
          element?.classList.contains('whitespace-pre-wrap') &&
          element.textContent ===
            'Path: /Users/example/project/package.json\nLimit: 20'
        )
      )
    ).toBeInTheDocument()
  })

  it('renders Command Code shell_command calls as Bash', () => {
    render(
      <ToolCallInline
        toolCall={{
          id: 'tool-commandcode-shell-1',
          name: 'shell_command',
          input: {
            command: 'date',
          },
        }}
      />
    )

    expect(screen.getByText('Bash')).toBeInTheDocument()
    expect(screen.getByText('date')).toBeInTheDocument()
    expect(screen.queryByText(/unhandled tool/i)).not.toBeInTheDocument()
  })

  it('renders additional Command Code snake_case tools without the unhandled fallback', () => {
    const tools = [
      {
        id: 'tool-write',
        name: 'write_file',
        input: {
          filePath: '/Users/example/project/.ai/demo.md',
          content: '# Demo',
        },
        label: 'Write',
        detail: 'demo.md',
      },
      {
        id: 'tool-glob',
        name: 'glob',
        input: { pattern: '*.md' },
        label: 'Glob',
        detail: '*.md',
      },
      {
        id: 'tool-grep',
        name: 'grep',
        input: { pattern: 'version', include: ['package.json'] },
        label: 'Grep',
        detail: '"version"',
      },
      {
        id: 'tool-list',
        name: 'read_directory',
        input: { path: '/Users/example/project/.ai' },
        label: 'List',
        detail: '/Users/example/project/.ai',
      },
      {
        id: 'tool-multi-read',
        name: 'read_multiple_files',
        input: {
          targetDirectory: '/Users/example/project/.ai',
          include: ['*.md'],
        },
        label: 'Read Multiple Files',
        detail: '*.md in /Users/example/project/.ai',
      },
    ]

    for (const tool of tools) {
      const { unmount } = render(
        <ToolCallInline
          toolCall={{
            id: tool.id,
            name: tool.name,
            input: tool.input,
          }}
        />
      )

      expect(screen.getByText(tool.label)).toBeInTheDocument()
      expect(screen.getByText(tool.detail)).toBeInTheDocument()
      expect(screen.queryByText(/unhandled tool/i)).not.toBeInTheDocument()
      unmount()
    }
  })

  it('renders FileChange diffs without duplicate raw output', () => {
    const { container } = render(
      <ToolCallInline
        toolCall={{
          id: 'tool-file-change-1',
          name: 'FileChange',
          input: [
            {
              path: '/tmp/chat-store.ts',
              kind: { type: 'update', move_path: null },
              diff: '@@ -1 +1 @@\n-old\n+new',
            },
          ],
          output:
            '[{"diff":"@@ -1 +1 @@\\n-old\\n+new","kind":{"type":"update","move_path":null},"path":"/tmp/chat-store.ts"}]',
        }}
      />
    )

    fireEvent.click(screen.getByRole('button'))

    expect(screen.getByText('chat-store.ts')).toBeInTheDocument()
    expect(screen.getByText('update')).toBeInTheDocument()
    expect(inlineFileDiffProps.at(-1)).toMatchObject({
      patch: '@@ -1 +1 @@\n-old\n+new',
      filePath: '/tmp/chat-store.ts',
    })
    expect(inlineFileDiffProps.at(-1)).not.toHaveProperty('neutral')
    // <FileDiff> renders its diff inside a <diffs-container> custom element
    expect(container.querySelector('diffs-container')).not.toBeNull()
    expect(screen.queryByText('Output:')).not.toBeInTheDocument()
  })

  it('falls back to parsing legacy FileChange output when input is empty', () => {
    const { container } = render(
      <ToolCallInline
        toolCall={{
          id: 'tool-file-change-2',
          name: 'FileChange',
          input: null,
          output:
            '[{"diff":"@@ -2 +2 @@\\n-before\\n+after","kind":{"type":"update","move_path":null},"path":"/tmp/legacy.ts"}]',
        }}
      />
    )

    fireEvent.click(screen.getByRole('button'))

    expect(screen.getAllByText('legacy.ts')).toHaveLength(2)
    expect(container.querySelector('diffs-container')).not.toBeNull()
    expect(screen.queryByText('Output:')).not.toBeInTheDocument()
  })
})

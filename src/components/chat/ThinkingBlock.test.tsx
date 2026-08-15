import { fireEvent, render, screen } from '@/test/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ThinkingBlock } from './ThinkingBlock'

const preferenceState = vi.hoisted(() => ({
  data: undefined as { group_tool_calls_enabled?: boolean } | undefined,
}))

vi.mock('@/services/preferences', () => ({
  usePreferences: () => ({ data: preferenceState.data }),
}))

describe('ThinkingBlock', () => {
  beforeEach(() => {
    preferenceState.data = undefined
  })

  it('marks collapsed thinking as flat when tool-call grouping is disabled', () => {
    preferenceState.data = { group_tool_calls_enabled: false }

    const { container } = render(
      <ThinkingBlock thinking="Let me inspect the file first." />
    )

    const root = container.querySelector('.timeline-tool-flat')
    expect(root).not.toBeNull()
    expect(root).toHaveAttribute('data-state', 'closed')
    expect(container.querySelector('.tool-call-row')).not.toBeNull()
    expect(screen.getByText('Thinking...')).toBeInTheDocument()
    expect(
      screen.queryByText('Let me inspect the file first.')
    ).not.toBeInTheDocument()
  })

  it('does not flatten collapsed thinking when tool-call grouping is on', () => {
    const { container } = render(
      <ThinkingBlock thinking="Let me inspect the file first." />
    )

    expect(container.querySelector('.timeline-tool-flat')).toBeNull()
    expect(container.querySelector('.tool-call-row')).not.toBeNull()
    expect(screen.getByText('Thinking...')).toBeInTheDocument()
  })

  it('restores the boxed expanded state in ungrouped mode', () => {
    preferenceState.data = { group_tool_calls_enabled: false }

    const { container } = render(
      <ThinkingBlock thinking="Let me inspect the file first." />
    )

    fireEvent.click(screen.getByText('Thinking...'))

    const root = container.querySelector('.timeline-tool-flat')
    expect(root).not.toBeNull()
    expect(root).toHaveAttribute('data-state', 'open')
    expect(
      screen.getByText('Let me inspect the file first.')
    ).toBeInTheDocument()
  })
})

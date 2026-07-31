import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { StatusLegendTooltip } from './StatusLegendTooltip'

// Render the tooltip content inline so the legend is always in the DOM (Radix
// only mounts content on hover/focus, which is flaky to drive in jsdom).
vi.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

const ALL_LABELS = [
  'Idle',
  'Planning',
  'Vibing',
  'Yoloing',
  'Waiting',
  'Review ready',
  'Permission required',
  'Completed',
]

describe('StatusLegendTooltip', () => {
  it('lists every session status so the dot teaches the whole system', () => {
    render(<StatusLegendTooltip status="waiting" current="permission" />)
    for (const label of ALL_LABELS) {
      expect(screen.getByText(label)).toBeInTheDocument()
    }
    // Descriptions explain the otherwise-ambiguous dot colors.
    expect(
      screen.getByText('Needs you to approve a tool before continuing')
    ).toBeInTheDocument()
  })

  it('highlights the current status and not the others', () => {
    render(<StatusLegendTooltip status="waiting" current="permission" />)

    const current = screen.getByText('Permission required')
    expect(current).toHaveClass('font-semibold')
    expect(current.closest('li')).toHaveClass('bg-accent')

    const other = screen.getByText('Idle')
    expect(other).not.toHaveClass('font-semibold')
    expect(other.closest('li')).not.toHaveClass('bg-accent')
  })

  it('highlights nothing when current is omitted', () => {
    render(<StatusLegendTooltip status="idle" />)
    for (const label of ALL_LABELS) {
      expect(screen.getByText(label)).not.toHaveClass('font-semibold')
    }
  })
})

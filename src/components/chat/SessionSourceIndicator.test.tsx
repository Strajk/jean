import { fireEvent, render, screen } from '@/test/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionSourceIndicator } from './SessionSourceIndicator'
import { openProjectCronDefinition } from '@/lib/project-cron'

vi.mock('@/lib/environment', async importOriginal => {
  const actual = (await importOriginal()) as Record<string, unknown>
  return {
    ...actual,
    canOpenInEditor: () => true,
  }
})

vi.mock('@/lib/project-cron', async importOriginal => {
  const actual = (await importOriginal()) as Record<string, unknown>
  return {
    ...actual,
    openProjectCronDefinition: vi.fn().mockResolvedValue(undefined),
  }
})

const openMock = vi.mocked(openProjectCronDefinition)

describe('SessionSourceIndicator', () => {
  beforeEach(() => {
    openMock.mockClear()
  })

  it('renders nothing for user-created sessions', () => {
    const { container } = render(<SessionSourceIndicator />)
    expect(container).toBeEmptyDOMElement()
  })

  it('opens the cron definition on click', () => {
    render(
      <SessionSourceIndicator
        source="cron"
        cronId="daily"
        sessionName="Daily digest"
        projectPath="/tmp/proj"
      />
    )

    fireEvent.click(
      screen.getByLabelText(
        'Created by project cron `daily` — click to open definition'
      )
    )

    expect(openMock).toHaveBeenCalledWith({
      projectPath: '/tmp/proj',
      cronId: 'daily',
      source: 'cron',
      sessionName: 'Daily digest',
    })
  })

  it('does not open an editor for nightshift sessions', () => {
    render(<SessionSourceIndicator source="nightshift" />)
    fireEvent.click(screen.getByLabelText('Created by Nightshift'))
    expect(openMock).not.toHaveBeenCalled()
  })
})

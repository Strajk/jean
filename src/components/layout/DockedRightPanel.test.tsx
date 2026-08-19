import { fireEvent, render, screen } from '@/test/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import { useUIStore } from '@/store/ui-store'
import {
  clampDockedRightPanelWidth,
  DockedRightPanel,
  DOCKED_RIGHT_PANEL_DEFAULT_WIDTH,
  DOCKED_RIGHT_PANEL_MAX_WIDTH,
  DOCKED_RIGHT_PANEL_MIN_WIDTH,
} from './DockedRightPanel'

describe('clampDockedRightPanelWidth', () => {
  it('clamps to min and max against the viewport', () => {
    expect(clampDockedRightPanelWidth(100, 1280)).toBe(
      DOCKED_RIGHT_PANEL_MIN_WIDTH
    )
    expect(clampDockedRightPanelWidth(2000, 1280)).toBe(
      DOCKED_RIGHT_PANEL_MAX_WIDTH
    )
    expect(clampDockedRightPanelWidth(500, 1280)).toBe(500)
  })

  it('shrinks the max when the window is narrow', () => {
    expect(clampDockedRightPanelWidth(800, 400)).toBe(376)
  })
})

describe('DockedRightPanel', () => {
  beforeEach(() => {
    useUIStore.setState({
      dockedRightPanelWidth: DOCKED_RIGHT_PANEL_DEFAULT_WIDTH,
    })
  })

  it('docks flush to the right edge with a left resize handle', () => {
    render(<DockedRightPanel aria-label="Scratchpad">notes</DockedRightPanel>)

    const dialog = screen.getByRole('dialog', { name: 'Scratchpad' })
    expect(dialog).toHaveClass('right-0')
    expect(dialog).not.toHaveClass('right-4')
    expect(dialog).toHaveStyle({
      width: `${DOCKED_RIGHT_PANEL_DEFAULT_WIDTH}px`,
    })
    expect(
      screen.getByRole('separator', { name: 'Resize panel' })
    ).toBeInTheDocument()
  })

  it('widens when the left handle is dragged left', () => {
    render(<DockedRightPanel aria-label="Scratchpad">notes</DockedRightPanel>)

    fireEvent.mouseDown(
      screen.getByRole('separator', { name: 'Resize panel' }),
      {
        button: 0,
        clientX: 800,
      }
    )
    fireEvent.mouseMove(document, { clientX: 700 })
    fireEvent.mouseUp(document)

    expect(useUIStore.getState().dockedRightPanelWidth).toBe(
      DOCKED_RIGHT_PANEL_DEFAULT_WIDTH + 100
    )
    expect(screen.getByRole('dialog', { name: 'Scratchpad' })).toHaveStyle({
      width: `${DOCKED_RIGHT_PANEL_DEFAULT_WIDTH + 100}px`,
    })
  })

  it('shares the resized width with the next overlay', () => {
    const { unmount } = render(
      <DockedRightPanel aria-label="Scratchpad">notes</DockedRightPanel>
    )
    fireEvent.mouseDown(
      screen.getByRole('separator', { name: 'Resize panel' }),
      {
        button: 0,
        clientX: 800,
      }
    )
    fireEvent.mouseMove(document, { clientX: 640 })
    fireEvent.mouseUp(document)
    unmount()

    render(
      <DockedRightPanel aria-label="Ephemeral prompt result">
        result
      </DockedRightPanel>
    )
    expect(
      screen.getByRole('dialog', { name: 'Ephemeral prompt result' })
    ).toHaveStyle({
      width: `${DOCKED_RIGHT_PANEL_DEFAULT_WIDTH + 160}px`,
    })
  })
})

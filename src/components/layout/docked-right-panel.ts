export const DOCKED_RIGHT_PANEL_DEFAULT_WIDTH = 480
export const DOCKED_RIGHT_PANEL_MIN_WIDTH = 280
export const DOCKED_RIGHT_PANEL_MAX_WIDTH = 900

export function clampDockedRightPanelWidth(
  width: number,
  viewportWidth = typeof window === 'undefined' ? 1280 : window.innerWidth
): number {
  const max = Math.min(
    DOCKED_RIGHT_PANEL_MAX_WIDTH,
    Math.max(DOCKED_RIGHT_PANEL_MIN_WIDTH, viewportWidth - 24)
  )
  return Math.min(
    max,
    Math.max(DOCKED_RIGHT_PANEL_MIN_WIDTH, Math.round(width))
  )
}

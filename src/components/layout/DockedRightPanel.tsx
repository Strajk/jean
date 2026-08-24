// Shared chrome for fork overlays that dock on the right edge
// (scratchpad, ephemeral, wording review, session references). Flush to the
// window's right side, with a left-edge handle so the user can drag left to widen.

import {
  useCallback,
  useEffect,
  useRef,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react'
import { cn } from '@/lib/utils'
import { useUIStore } from '@/store/ui-store'
import {
  clampDockedRightPanelWidth,
  DOCKED_RIGHT_PANEL_MAX_WIDTH,
  DOCKED_RIGHT_PANEL_MIN_WIDTH,
} from './docked-right-panel'

export {
  clampDockedRightPanelWidth,
  DOCKED_RIGHT_PANEL_DEFAULT_WIDTH,
  DOCKED_RIGHT_PANEL_MAX_WIDTH,
  DOCKED_RIGHT_PANEL_MIN_WIDTH,
} from './docked-right-panel'

interface DockedRightPanelProps {
  children: ReactNode
  'aria-label': string
  className?: string
  onClick?: (event: ReactMouseEvent<HTMLDivElement>) => void
}

export function DockedRightPanel({
  children,
  'aria-label': ariaLabel,
  className,
  onClick,
}: DockedRightPanelProps) {
  const width = useUIStore(state => state.dockedRightPanelWidth)
  const containerRef = useRef<HTMLDivElement>(null)

  const handleResizeStart = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      const startX = event.clientX
      const startWidth = useUIStore.getState().dockedRightPanelWidth
      let nextWidth = startWidth
      const previousCursor = document.body.style.cursor
      const previousUserSelect = document.body.style.userSelect
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'

      const onMove = (moveEvent: MouseEvent) => {
        // Panel is flush to the right — drag left widens it.
        const delta = startX - moveEvent.clientX
        nextWidth = clampDockedRightPanelWidth(startWidth + delta)
        if (containerRef.current) {
          containerRef.current.style.width = `${nextWidth}px`
        }
      }
      const onUp = () => {
        document.removeEventListener('mousemove', onMove)
        document.removeEventListener('mouseup', onUp)
        document.body.style.cursor = previousCursor
        document.body.style.userSelect = previousUserSelect
        useUIStore.getState().setDockedRightPanelWidth(nextWidth)
      }
      document.addEventListener('mousemove', onMove)
      document.addEventListener('mouseup', onUp)
    },
    []
  )

  // Keep an oversized panel inside the viewport on open and after a resize.
  useEffect(() => {
    const clampToViewport = () => {
      const current = useUIStore.getState().dockedRightPanelWidth
      const next = clampDockedRightPanelWidth(current)
      if (next !== current) {
        useUIStore.getState().setDockedRightPanelWidth(next)
      }
    }
    clampToViewport()
    window.addEventListener('resize', clampToViewport)
    return () => window.removeEventListener('resize', clampToViewport)
  }, [])

  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.style.width = `${width}px`
    }
  }, [width])

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-label={ariaLabel}
      className={cn(
        'fixed right-0 bottom-0 top-16 z-50 flex flex-col',
        'rounded-l-lg border border-r-0 border-border bg-popover text-popover-foreground shadow-2xl',
        className
      )}
      style={{ width }}
      onClick={onClick}
    >
      <div
        role="separator"
        tabIndex={-1}
        aria-orientation="vertical"
        aria-label="Resize panel"
        aria-valuenow={width}
        aria-valuemin={DOCKED_RIGHT_PANEL_MIN_WIDTH}
        aria-valuemax={DOCKED_RIGHT_PANEL_MAX_WIDTH}
        className="absolute inset-y-0 left-0 z-10 w-px"
        onMouseDown={handleResizeStart}
      >
        <div className="absolute inset-y-0 -left-1.5 w-3 cursor-col-resize hover:bg-ring/30" />
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-l-lg">
        {children}
      </div>
    </div>
  )
}

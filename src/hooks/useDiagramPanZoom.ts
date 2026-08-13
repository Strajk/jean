import { useCallback, useEffect, useRef, useState } from 'react'

export const MIN_SCALE = 0.1
export const MAX_SCALE = 8
export const ZOOM_PRESETS = [25, 50, 100, 200, 400] as const

const STEP_FACTOR = 1.25
// Browsers report a trackpad pinch as ctrl+wheel with much smaller deltas than a
// mouse wheel, so the two need different sensitivities or pinch feels inert and
// the wheel feels twitchy.
const WHEEL_SENSITIVITY_MOUSE = 0.003
const WHEEL_SENSITIVITY_PINCH = 0.01
// deltaY arrives in lines or pages on some devices; normalize to rough pixels.
const LINE_DELTA_PX = 16
const PAGE_DELTA_PX = 800

export interface View {
  x: number
  y: number
  scale: number
}

export const INITIAL_VIEW: View = { x: 0, y: 0, scale: 1 }

function clampScale(scale: number) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))
}

/** Zoom about a focal point so content under the cursor stays put. */
function zoomAt(view: View, nextScale: number, focalX: number, focalY: number) {
  const scale = clampScale(nextScale)
  if (scale === view.scale) return view
  const ratio = scale / view.scale
  return {
    x: focalX - ratio * (focalX - view.x),
    y: focalY - ratio * (focalY - view.y),
    scale,
  }
}

interface Options {
  /** Reset the view whenever this flips to true (e.g. a viewer opening). */
  active: boolean
  /**
   * Natural diagram size for fit-to-viewport, as primitives rather than an
   * object: a caller computing `{width, height}` inline would hand us a new
   * reference every render, destabilizing the callbacks below — and an unstable
   * computeFitScale makes the fit-on-activate effect re-run on every state
   * change and overwrite whatever the user just zoomed to.
   */
  contentWidth: number | null
  contentHeight: number | null
  /** Bind Cmd/Ctrl +/-/0 while active. */
  keyboardShortcuts?: boolean
  /** Fit the diagram to the viewport on activation instead of showing 1:1. */
  fitOnActivate?: boolean
}

/**
 * Wheel/pinch zoom + drag pan for a diagram viewport.
 *
 * Button- and keyboard-driven zoom animates; wheel and drag don't, because a
 * transition on continuous input lags behind the pointer.
 */
export function useDiagramPanZoom({
  active,
  contentWidth,
  contentHeight,
  keyboardShortcuts = false,
  fitOnActivate = false,
}: Options) {
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const [view, setView] = useState<View>(INITIAL_VIEW)
  const [dragging, setDragging] = useState(false)
  const [animating, setAnimating] = useState(false)
  const dragRef = useRef<{ pointerId: number; x: number; y: number } | null>(
    null
  )

  /**
   * Ref callback rather than an effect, because the viewport can live inside a
   * portal that mounts in a later commit than the hook's own effects — an effect
   * keyed on `active` would run while the node is still null, silently never
   * attaching the wheel listener. Attaching on ref-attach can't race.
   *
   * The listener has to be native and non-passive: React's onWheel is passive, so
   * preventDefault() there can't stop the page scrolling behind the viewer.
   */
  const attachViewport = useCallback((node: HTMLDivElement | null) => {
    viewportRef.current = node
    if (!node) return

    const handleWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return
      event.preventDefault()
      const px =
        event.deltaMode === 1
          ? event.deltaY * LINE_DELTA_PX
          : event.deltaMode === 2
            ? event.deltaY * PAGE_DELTA_PX
            : event.deltaY
      const sensitivity = event.ctrlKey
        ? WHEEL_SENSITIVITY_PINCH
        : WHEEL_SENSITIVITY_MOUSE
      const rect = node.getBoundingClientRect()
      const focalX = event.clientX - rect.left - rect.width / 2
      const focalY = event.clientY - rect.top - rect.height / 2
      setAnimating(false)
      setView(current =>
        zoomAt(
          current,
          current.scale * Math.pow(2, -px * sensitivity),
          focalX,
          focalY
        )
      )
    }

    node.addEventListener('wheel', handleWheel, { passive: false })
    return () => {
      node.removeEventListener('wheel', handleWheel)
      viewportRef.current = null
    }
  }, [])

  /** Scale that makes the diagram fit the viewport, never magnifying past 1:1. */
  const computeFitScale = useCallback(() => {
    const viewport = viewportRef.current
    if (!viewport || !contentWidth || !contentHeight) return 1
    const rect = viewport.getBoundingClientRect()
    if (!rect.width || !rect.height) return 1
    // Leave a margin so the diagram doesn't touch the viewport edges.
    const usableWidth = rect.width * 0.92
    const usableHeight = rect.height * 0.92
    return clampScale(
      Math.min(usableWidth / contentWidth, usableHeight / contentHeight, 1)
    )
  }, [contentWidth, contentHeight])

  const fitToViewport = useCallback(() => {
    setAnimating(true)
    setView({ x: 0, y: 0, scale: computeFitScale() })
  }, [computeFitScale])

  const reset = useCallback(() => {
    setAnimating(true)
    setView(INITIAL_VIEW)
    setDragging(false)
    dragRef.current = null
  }, [])

  // On activation, start from a view that shows the whole diagram. Measuring
  // needs the viewport laid out, so this runs in an effect rather than initial
  // state; a rAF lets the open animation establish the final size first.
  //
  // The ref makes this fire exactly once per activation. Belt-and-braces against
  // the failure mode above: if this effect ever re-ran mid-session it would snap
  // the view back to "fit" and make the zoom controls look broken.
  const hasFitRef = useRef(false)
  useEffect(() => {
    if (!active) {
      hasFitRef.current = false
      setView(INITIAL_VIEW)
      setDragging(false)
      dragRef.current = null
      return
    }
    if (!fitOnActivate || hasFitRef.current) return
    hasFitRef.current = true
    const raf = requestAnimationFrame(() => {
      setAnimating(false)
      setView({ x: 0, y: 0, scale: computeFitScale() })
    })
    return () => cancelAnimationFrame(raf)
  }, [active, fitOnActivate, computeFitScale])

  const zoomByStep = useCallback((direction: 'in' | 'out') => {
    setAnimating(true)
    setView(current =>
      zoomAt(
        current,
        direction === 'in'
          ? current.scale * STEP_FACTOR
          : current.scale / STEP_FACTOR,
        0,
        0
      )
    )
  }, [])

  const zoomToPercent = useCallback((percent: number) => {
    setAnimating(true)
    setView({ x: 0, y: 0, scale: clampScale(percent / 100) })
  }, [])

  useEffect(() => {
    if (!active || !keyboardShortcuts) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.metaKey && !event.ctrlKey) return
      if (event.key === '=' || event.key === '+') {
        event.preventDefault()
        zoomByStep('in')
      } else if (event.key === '-') {
        event.preventDefault()
        zoomByStep('out')
      } else if (event.key === '0') {
        event.preventDefault()
        fitToViewport()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, keyboardShortcuts, zoomByStep, fitToViewport])

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!event.isPrimary) return
      if (event.pointerType === 'mouse' && event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
      setAnimating(false)
      setDragging(true)
      setView(current => {
        dragRef.current = {
          pointerId: event.pointerId,
          x: event.clientX - current.x,
          y: event.clientY - current.y,
        }
        return current
      })
    },
    []
  )

  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      setView(current => ({
        ...current,
        x: event.clientX - drag.x,
        y: event.clientY - drag.y,
      }))
    },
    []
  )

  const onPointerEnd = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (dragRef.current?.pointerId !== event.pointerId) return
      dragRef.current = null
      setDragging(false)
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    },
    []
  )

  return {
    /** Attach to the scrolling/zooming viewport element. */
    viewportRef: attachViewport,
    view,
    dragging,
    animating,
    stopAnimating: useCallback(() => setAnimating(false), []),
    fitToViewport,
    reset,
    zoomByStep,
    zoomToPercent,
    /** Style for the transformed diagram wrapper. */
    transformStyle: {
      transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
      transformOrigin: 'center center',
      transition: animating ? 'transform 150ms ease-out' : 'none',
    } satisfies React.CSSProperties,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
      onDoubleClick: fitToViewport,
    },
  }
}

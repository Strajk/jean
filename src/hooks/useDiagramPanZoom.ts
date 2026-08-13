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
const PAN_STEP_PX = 48
const PAN_STEP_FAST_PX = 192

export interface View {
  x: number
  y: number
  scale: number
}

export const INITIAL_VIEW: View = { x: 0, y: 0, scale: 1 }

export function clampScale(scale: number) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))
}

/** Zoom about a focal point so content under the cursor stays put. */
export function zoomAt(view: View, nextScale: number, focalX: number, focalY: number) {
  const scale = clampScale(nextScale)
  if (scale === view.scale) return view
  const ratio = scale / view.scale
  return {
    x: focalX - ratio * (focalX - view.x),
    y: focalY - ratio * (focalY - view.y),
    scale,
  }
}

export function wheelDeltaPx(delta: number, deltaMode: number): number {
  if (deltaMode === 1) return delta * LINE_DELTA_PX
  if (deltaMode === 2) return delta * PAGE_DELTA_PX
  return delta
}

/**
 * Miro-lite wheel routing:
 * - pinch (ctrl+wheel) or cmd/ctrl+scroll → zoom toward cursor
 * - discrete mouse-wheel ticks → zoom toward cursor
 * - two-finger trackpad scroll → pan
 */
export function shouldZoomWheel(event: {
  ctrlKey: boolean
  metaKey: boolean
  deltaMode: number
  deltaX: number
  deltaY: number
}): boolean {
  if (event.ctrlKey || event.metaKey) return true
  // DOM_DELTA_LINE / PAGE is a physical mouse wheel, not a pixel trackpad.
  if (event.deltaMode !== 0) return true
  // Simultaneous X+Y is a two-finger trackpad swipe.
  if (event.deltaX !== 0) return false
  // Mouse wheels in pixel mode fire ~100–120px ticks; trackpad steps are small.
  return Math.abs(event.deltaY) >= 50
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    Boolean(target.isContentEditable)
  )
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
  /** Bind canvas shortcuts while active. */
  keyboardShortcuts?: boolean
  /** Fit the diagram to the viewport on activation instead of showing 1:1. */
  fitOnActivate?: boolean
}

/**
 * Miro-lite canvas: trackpad pans, pinch/mouse-wheel zooms toward the cursor,
 * drag / space-drag / middle-drag pans, double-click zooms in (shift zooms out).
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
  const [spaceHeld, setSpaceHeld] = useState(false)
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
      event.preventDefault()
      setAnimating(false)

      if (shouldZoomWheel(event)) {
        const px = wheelDeltaPx(event.deltaY, event.deltaMode)
        if (px === 0) return
        const sensitivity = event.ctrlKey
          ? WHEEL_SENSITIVITY_PINCH
          : WHEEL_SENSITIVITY_MOUSE
        const rect = node.getBoundingClientRect()
        const focalX = event.clientX - rect.left - rect.width / 2
        const focalY = event.clientY - rect.top - rect.height / 2
        setView(current =>
          zoomAt(
            current,
            current.scale * Math.pow(2, -px * sensitivity),
            focalX,
            focalY
          )
        )
        return
      }

      const dx = wheelDeltaPx(event.deltaX, event.deltaMode)
      const dy = wheelDeltaPx(event.deltaY, event.deltaMode)
      if (dx === 0 && dy === 0) return
      setView(current => ({
        ...current,
        x: current.x - dx,
        y: current.y - dy,
      }))
    }

    const preventMiddleAutoscroll = (event: MouseEvent) => {
      if (event.button === 1) event.preventDefault()
    }

    node.addEventListener('wheel', handleWheel, { passive: false })
    node.addEventListener('mousedown', preventMiddleAutoscroll)
    return () => {
      node.removeEventListener('wheel', handleWheel)
      node.removeEventListener('mousedown', preventMiddleAutoscroll)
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

  const focalFromClient = useCallback((clientX: number, clientY: number) => {
    const viewport = viewportRef.current
    if (!viewport) return { x: 0, y: 0 }
    const rect = viewport.getBoundingClientRect()
    return {
      x: clientX - rect.left - rect.width / 2,
      y: clientY - rect.top - rect.height / 2,
    }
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
      setSpaceHeld(false)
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

  const zoomByStep = useCallback((direction: 'in' | 'out', focalX = 0, focalY = 0) => {
    setAnimating(true)
    setView(current =>
      zoomAt(
        current,
        direction === 'in'
          ? current.scale * STEP_FACTOR
          : current.scale / STEP_FACTOR,
        focalX,
        focalY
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
      if (event.key === ' ' && !isTypingTarget(event.target)) {
        event.preventDefault()
        if (!event.repeat) setSpaceHeld(true)
        return
      }

      if (isTypingTarget(event.target)) return

      if (event.key === '=' || event.key === '+' || event.key === 'Add') {
        event.preventDefault()
        zoomByStep('in')
      } else if (event.key === '-' || event.key === 'Subtract') {
        event.preventDefault()
        zoomByStep('out')
      } else if (event.key === '0') {
        // Cmd+0 and bare 0 both fit. Do not bind Cmd+1 — that's worktree/tab
        // switching in Jean.
        event.preventDefault()
        fitToViewport()
      } else if (event.key === '1' && !event.metaKey && !event.ctrlKey) {
        event.preventDefault()
        reset()
      } else if (event.key.startsWith('Arrow')) {
        event.preventDefault()
        const step = event.shiftKey ? PAN_STEP_FAST_PX : PAN_STEP_PX
        setAnimating(false)
        setView(current => ({
          ...current,
          x:
            current.x +
            (event.key === 'ArrowLeft'
              ? step
              : event.key === 'ArrowRight'
                ? -step
                : 0),
          y:
            current.y +
            (event.key === 'ArrowUp'
              ? step
              : event.key === 'ArrowDown'
                ? -step
                : 0),
        }))
      }
    }

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === ' ') setSpaceHeld(false)
    }

    const onBlur = () => setSpaceHeld(false)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [active, keyboardShortcuts, zoomByStep, fitToViewport, reset])

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!event.isPrimary && event.button !== 1) return
      const isLeft = event.pointerType !== 'mouse' || event.button === 0
      const isMiddle = event.pointerType === 'mouse' && event.button === 1
      if (!isLeft && !isMiddle) return
      event.preventDefault()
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

  const onDoubleClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const focal = focalFromClient(event.clientX, event.clientY)
      zoomByStep(event.shiftKey ? 'out' : 'in', focal.x, focal.y)
    },
    [focalFromClient, zoomByStep]
  )

  return {
    /** Attach to the scrolling/zooming viewport element. */
    viewportRef: attachViewport,
    view,
    dragging,
    spaceHeld,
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
      onDoubleClick,
      onAuxClick: (event: React.MouseEvent<HTMLDivElement>) => {
        if (event.button === 1) event.preventDefault()
      },
    },
  }
}

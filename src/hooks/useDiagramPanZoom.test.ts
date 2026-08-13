import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import {
  INITIAL_VIEW,
  isTypingTarget,
  shouldZoomWheel,
  useDiagramPanZoom,
  wheelDeltaPx,
  zoomAt,
} from './useDiagramPanZoom'

describe('zoomAt', () => {
  it('keeps the focal point stationary', () => {
    const view = { x: -40, y: 20, scale: 1 }
    const next = zoomAt(view, 2, 80, -10)

    expect(next.scale).toBe(2)
    expect(next.x).toBe(80 - 2 * (80 - view.x))
    expect(next.y).toBe(-10 - 2 * (-10 - view.y))
  })

  it('is a no-op at the same scale', () => {
    const view = { x: 4, y: 5, scale: 1 }
    expect(zoomAt(view, 1, 10, 10)).toBe(view)
  })
})

describe('wheelDeltaPx', () => {
  it('normalizes line and page modes to pixels', () => {
    expect(wheelDeltaPx(2, 0)).toBe(2)
    expect(wheelDeltaPx(2, 1)).toBe(32)
    expect(wheelDeltaPx(1, 2)).toBe(800)
  })
})

describe('shouldZoomWheel', () => {
  const pixel = (over: Partial<Parameters<typeof shouldZoomWheel>[0]> = {}) => ({
    ctrlKey: false,
    metaKey: false,
    deltaMode: 0,
    deltaX: 0,
    deltaY: 8,
    ...over,
  })

  it('zooms on pinch and modifier+scroll', () => {
    expect(shouldZoomWheel(pixel({ ctrlKey: true }))).toBe(true)
    expect(shouldZoomWheel(pixel({ metaKey: true }))).toBe(true)
  })

  it('zooms on a discrete mouse-wheel tick', () => {
    expect(shouldZoomWheel(pixel({ deltaMode: 1, deltaY: 1 }))).toBe(true)
    expect(shouldZoomWheel(pixel({ deltaY: 120 }))).toBe(true)
  })

  it('pans on a two-finger trackpad swipe', () => {
    expect(shouldZoomWheel(pixel({ deltaX: 6, deltaY: 10 }))).toBe(false)
    expect(shouldZoomWheel(pixel({ deltaY: 12 }))).toBe(false)
  })
})

describe('isTypingTarget', () => {
  it('ignores canvas keys while a form control is focused', () => {
    const select = document.createElement('select')
    const div = document.createElement('div')
    expect(isTypingTarget(select)).toBe(true)
    expect(isTypingTarget(div)).toBe(false)
  })
})

describe('useDiagramPanZoom', () => {
  it('fits on activate when the viewport is larger than the diagram', () => {
    const { result } = renderHook(() =>
      useDiagramPanZoom({
        active: true,
        contentWidth: 2000,
        contentHeight: 1000,
        keyboardShortcuts: true,
        fitOnActivate: true,
      })
    )

    const viewport = document.createElement('div')
    viewport.getBoundingClientRect = () =>
      ({
        width: 1000,
        height: 800,
        left: 0,
        top: 0,
        right: 1000,
        bottom: 800,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect

    act(() => {
      result.current.viewportRef(viewport)
    })

    act(() => {
      result.current.fitToViewport()
    })

    // 1000*0.92 / 2000 = 0.46, 800*0.92 / 1000 = 0.736 → 0.46
    expect(result.current.view.scale).toBeCloseTo(0.46)
    expect(result.current.view).toMatchObject({ x: 0, y: 0 })
  })

  it('treats 0 as fit and 1 as actual size', () => {
    const { result } = renderHook(() =>
      useDiagramPanZoom({
        active: true,
        contentWidth: 400,
        contentHeight: 400,
        keyboardShortcuts: true,
      })
    )

    act(() => {
      result.current.zoomToPercent(200)
    })
    expect(result.current.view.scale).toBe(2)

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '1' }))
    })
    expect(result.current.view).toEqual(INITIAL_VIEW)

    const viewport = document.createElement('div')
    viewport.getBoundingClientRect = () =>
      ({
        width: 200,
        height: 200,
        left: 0,
        top: 0,
        right: 200,
        bottom: 200,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect
    act(() => {
      result.current.viewportRef(viewport)
    })
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '0' }))
    })
    expect(result.current.view.scale).toBeLessThan(1)
  })

  it('does not steal Cmd+1 (worktree/tab switching)', () => {
    const { result } = renderHook(() =>
      useDiagramPanZoom({
        active: true,
        contentWidth: 100,
        contentHeight: 100,
        keyboardShortcuts: true,
      })
    )

    act(() => {
      result.current.zoomToPercent(200)
    })
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: '1', metaKey: true })
      )
    })
    expect(result.current.view.scale).toBe(2)
  })

  it('pans on a trackpad wheel and zooms on a mouse-wheel tick', () => {
    const { result } = renderHook(() =>
      useDiagramPanZoom({
        active: true,
        contentWidth: 100,
        contentHeight: 100,
      })
    )

    const viewport = document.createElement('div')
    viewport.getBoundingClientRect = () =>
      ({
        width: 400,
        height: 300,
        left: 0,
        top: 0,
        right: 400,
        bottom: 300,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect

    act(() => {
      result.current.viewportRef(viewport)
    })

    act(() => {
      viewport.dispatchEvent(
        new WheelEvent('wheel', {
          deltaX: 12,
          deltaY: 8,
          deltaMode: 0,
          cancelable: true,
        })
      )
    })
    expect(result.current.view).toMatchObject({ x: -12, y: -8, scale: 1 })

    const before = result.current.view.scale
    act(() => {
      viewport.dispatchEvent(
        new WheelEvent('wheel', {
          deltaY: 120,
          deltaMode: 0,
          clientX: 200,
          clientY: 150,
          cancelable: true,
        })
      )
    })
    expect(result.current.view.scale).toBeLessThan(before)
  })

  it('pans with arrow keys', () => {
    const { result } = renderHook(() =>
      useDiagramPanZoom({
        active: true,
        contentWidth: 100,
        contentHeight: 100,
        keyboardShortcuts: true,
      })
    )

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    })
    expect(result.current.view.x).toBe(-48)

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true })
      )
    })
    expect(result.current.view.y).toBe(-192)
  })
})

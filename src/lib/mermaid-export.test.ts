import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.restoreAllMocks()
})
import {
  DEFAULT_PNG_FILENAME,
  PNG_EXPORT_SCALE,
  cssColorToSrgb,
  downloadBlob,
  prepareSvgForRaster,
  replaceCssVariables,
  saveDiagramPng,
  svgToPngBlob,
  copyDiagramPng,
} from './mermaid-export'

describe('replaceCssVariables', () => {
  it('bakes resolved tokens and leaves unknown ones alone', () => {
    const svg =
      '<svg fill="var(--foreground)" stroke="var(--missing)" style="color: var(--foreground, #000)"/>'

    const result = replaceCssVariables(svg, name =>
      name === '--foreground' ? 'rgb(1, 2, 3)' : null
    )

    expect(result).toContain('fill="rgb(1, 2, 3)"')
    expect(result).toContain('stroke="var(--missing)"')
    expect(result).toContain('color: rgb(1, 2, 3)')
  })
})

describe('cssColorToSrgb', () => {
  it('round-trips an rgb color through the canvas', () => {
    expect(cssColorToSrgb('rgb(10, 20, 30)')).toBe('rgb(10, 20, 30)')
  })
})

describe('prepareSvgForRaster', () => {
  it('adds xmlns, font-family, and inlines :root tokens', () => {
    document.documentElement.style.setProperty('--foreground', 'rgb(4, 5, 6)')
    document.documentElement.style.fontFamily = 'JeanSans, sans-serif'

    const prepared = prepareSvgForRaster(
      '<svg viewBox="0 0 10 10"><rect fill="var(--foreground)"/></svg>'
    )

    expect(prepared).toContain('xmlns="http://www.w3.org/2000/svg"')
    expect(prepared).toContain('font-family="JeanSans, sans-serif"')
    expect(prepared).toContain('fill="rgb(4, 5, 6)"')
    expect(prepared).not.toContain('var(--foreground)')

    document.documentElement.style.removeProperty('--foreground')
    document.documentElement.style.fontFamily = ''
  })
})

describe('svgToPngBlob', () => {
  const draws: { w: number; h: number }[] = []

  beforeEach(() => {
    draws.length = 0

    class FakeImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_url: string) {
        queueMicrotask(() => this.onload?.())
      }
    }
    vi.stubGlobal('Image', FakeImage)

    HTMLCanvasElement.prototype.getContext = vi.fn(() => {
      return {
        fillRect: vi.fn(),
        drawImage: vi.fn(),
        fillStyle: '',
        clearRect: vi.fn(),
        getImageData: () => ({ data: [255, 255, 255, 255] }),
      }
    }) as unknown as typeof HTMLCanvasElement.prototype.getContext

    HTMLCanvasElement.prototype.toBlob = function (cb) {
      draws.push({ w: this.width, h: this.height })
      cb(new Blob(['png'], { type: 'image/png' }))
    }
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('rasterizes at 2× the viewBox by default', async () => {
    const blob = await svgToPngBlob(
      '<svg viewBox="0 0 100 50" xmlns="http://www.w3.org/2000/svg"></svg>'
    )

    expect(blob.type).toBe('image/png')
    expect(draws[0]).toEqual({
      w: 100 * PNG_EXPORT_SCALE,
      h: 50 * PNG_EXPORT_SCALE,
    })
  })

  it('honors an explicit scale', async () => {
    await svgToPngBlob('<svg viewBox="0 0 10 10"></svg>', { scale: 3 })

    expect(draws[0]).toEqual({ w: 30, h: 30 })
  })

  it('rejects a diagram with no size', async () => {
    await expect(svgToPngBlob('<svg></svg>')).rejects.toThrow(
      'Diagram has no measurable size'
    )
  })
})

describe('downloadBlob', () => {
  it('clicks a temporary download link', () => {
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined)

    downloadBlob(new Blob(['x'], { type: 'image/png' }), 'diagram.png')

    expect(click).toHaveBeenCalledOnce()
  })
})

describe('saveDiagramPng', () => {
  beforeEach(() => {
    class FakeImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_url: string) {
        queueMicrotask(() => this.onload?.())
      }
    }
    vi.stubGlobal('Image', FakeImage)
    HTMLCanvasElement.prototype.getContext = vi.fn(() => {
      return {
        fillRect: vi.fn(),
        drawImage: vi.fn(),
        fillStyle: '',
        clearRect: vi.fn(),
        getImageData: () => ({ data: [255, 255, 255, 255] }),
      }
    }) as unknown as typeof HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.toBlob = function (cb) {
      cb(new Blob(['png'], { type: 'image/png' }))
    }
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('uses a browser download outside the native app', async () => {
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined)

    await expect(
      saveDiagramPng('<svg viewBox="0 0 8 8"></svg>')
    ).resolves.toBe('saved')
    expect(click).toHaveBeenCalledOnce()
  })

  it('keeps the default filename', () => {
    expect(DEFAULT_PNG_FILENAME).toBe('mermaid-diagram.png')
  })
})

describe('copyDiagramPng', () => {
  beforeEach(() => {
    class FakeImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_url: string) {
        queueMicrotask(() => this.onload?.())
      }
    }
    vi.stubGlobal('Image', FakeImage)
    class FakeClipboardItem {
      constructor(public items: Record<string, unknown>) {}
    }
    vi.stubGlobal('ClipboardItem', FakeClipboardItem)
    HTMLCanvasElement.prototype.getContext = vi.fn(() => {
      return {
        fillRect: vi.fn(),
        drawImage: vi.fn(),
        fillStyle: '',
        clearRect: vi.fn(),
        getImageData: () => ({ data: [255, 255, 255, 255] }),
      }
    }) as unknown as typeof HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.toBlob = function (cb) {
      cb(new Blob(['png'], { type: 'image/png' }))
    }
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('puts a PNG ClipboardItem on the clipboard', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write },
    })

    await copyDiagramPng('<svg viewBox="0 0 8 8"></svg>')

    expect(write).toHaveBeenCalledOnce()
  })
})

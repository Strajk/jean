import { copyImageToClipboard } from '@/lib/clipboard'
import { isNativeApp } from '@/lib/environment'
import { parseSvgSize } from '@/lib/mermaid-render'

/** Raster scale for "Export PNG". 2x is sharp on retina without huge files. */
export const PNG_EXPORT_SCALE = 2
export const DEFAULT_PNG_FILENAME = 'mermaid-diagram.png'

let srgbContext: CanvasRenderingContext2D | null | undefined

/**
 * Normalize any CSS color to sRGB. Isolated SVG-as-image documents do not
 * inherit Jean's theme, and some raster paths still choke on `oklch()`.
 */
export function cssColorToSrgb(color: string): string {
  if (srgbContext === undefined) {
    srgbContext =
      document.createElement('canvas').getContext('2d', {
        willReadFrequently: true,
      }) ?? null
  }
  const ctx = srgbContext
  if (!ctx) return color
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 1, 1)
  const pixel = ctx.getImageData(0, 0, 1, 1).data
  const [r, g, b, a] = [pixel[0], pixel[1], pixel[2], pixel[3] ?? 255]
  return a === 255
    ? `rgb(${r}, ${g}, ${b})`
    : `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`
}

/**
 * Replace `var(--token)` (optional fallback) using the provided resolver.
 * beautiful-mermaid colors are CSS variables; an <img> of that SVG cannot
 * see Jean's :root tokens, so they have to be baked in before rasterizing.
 */
export function replaceCssVariables(
  svg: string,
  resolve: (name: string) => string | null
): string {
  return svg.replace(
    /var\(\s*(--[\w-]+)\s*(?:,[^)]+)?\)/g,
    (full, name: string) => resolve(name) ?? full
  )
}

export function resolveThemeColor(token: string): string {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue(token)
    .trim()
  return cssColorToSrgb(raw || '#ffffff')
}

/** Bake theme colors + a concrete font so the isolated SVG document paints. */
export function prepareSvgForRaster(svg: string): string {
  const styles = getComputedStyle(document.documentElement)
  const prepared = replaceCssVariables(svg, name => {
    const raw = styles.getPropertyValue(name).trim()
    return raw ? cssColorToSrgb(raw) : null
  })

  let next = prepared
  if (!/\sxmlns=/.test(next)) {
    next = next.replace(/<svg\b/, '<svg xmlns="http://www.w3.org/2000/svg"')
  }

  const fontFamily = styles.fontFamily.trim()
  const openingTag = next.slice(0, next.indexOf('>') + 1)
  if (fontFamily && !/\sfont-family=/.test(openingTag)) {
    const escaped = fontFamily.replace(/"/g, "'")
    next = next.replace(/<svg\b/, `<svg font-family="${escaped}"`)
  }

  return next
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Failed to rasterize diagram'))
    img.src = url
  })
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob) reject(new Error('Failed to encode PNG'))
      else resolve(blob)
    }, 'image/png')
  })
}

export async function svgToPngBlob(
  svg: string,
  options: { scale?: number; background?: string } = {}
): Promise<Blob> {
  const scale = options.scale ?? PNG_EXPORT_SCALE
  const size = parseSvgSize(svg)
  if (!size) throw new Error('Diagram has no measurable size')

  const width = Math.max(1, Math.round(size.width * scale))
  const height = Math.max(1, Math.round(size.height * scale))
  const background = options.background ?? resolveThemeColor('--background')
  const prepared = prepareSvgForRaster(svg)

  const objectUrl = URL.createObjectURL(
    new Blob([prepared], { type: 'image/svg+xml;charset=utf-8' })
  )
  try {
    const img = await loadImage(objectUrl)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Could not create canvas')
    ctx.fillStyle = background
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, 0, 0, width, height)
    return await canvasToBlob(canvas)
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

/**
 * Native app: save dialog + write the PNG. Web access: browser download.
 * Returns `cancelled` when the user dismisses the native save dialog.
 */
export async function saveDiagramPng(
  svg: string,
  filename = DEFAULT_PNG_FILENAME
): Promise<'saved' | 'cancelled'> {
  const blob = await svgToPngBlob(svg)

  if (isNativeApp()) {
    const { save } = await import('@tauri-apps/plugin-dialog')
    const { writeFile } = await import('@tauri-apps/plugin-fs')
    const { downloadDir, join } = await import('@tauri-apps/api/path')
    const defaultPath = await join(await downloadDir(), filename)
    const path = await save({
      title: 'Export diagram',
      defaultPath,
      filters: [{ name: 'PNG image', extensions: ['png'] }],
    })
    if (!path) return 'cancelled'
    try {
      await writeFile(path, new Uint8Array(await blob.arrayBuffer()))
      return 'saved'
    } catch {
      // Path outside the fs scope (e.g. an external volume) — fall back to a
      // browser-style download rather than failing the export.
      downloadBlob(blob, filename)
      return 'saved'
    }
  }

  downloadBlob(blob, filename)
  return 'saved'
}

/** Rasterize at 2× and put the PNG on the clipboard. */
export async function copyDiagramPng(svg: string): Promise<void> {
  await copyImageToClipboard(svgToPngBlob(svg))
}

import type { Mermaid, MermaidConfig } from 'mermaid'
import type { RenderOptions } from 'beautiful-mermaid'

/**
 * Two-engine mermaid rendering.
 *
 * `beautiful-mermaid` is preferred: it emits CSS-variable-driven SVG, so a
 * diagram tracks Jean's palette through the cascade with no re-render on theme
 * change, and it renders synchronously once loaded. It only covers flowchart,
 * state, sequence, class, ER and xychart though, and rejects anything else with
 * an `Invalid mermaid header` error — so upstream `mermaid` stays as the
 * fallback for gantt/pie/gitGraph/mindmap/journey/timeline/C4/etc.
 *
 * Detection is delegated to beautiful-mermaid (try it, catch, fall back) rather
 * than matched against a hardcoded header list, so the library stays the source
 * of truth for what it supports as it gains diagram types.
 */
export type DiagramEngine = 'beautiful-mermaid' | 'mermaid'

export interface RenderedDiagram {
  svg: string
  engine: DiagramEngine
  /**
   * True when the SVG's colors are `var(--token)` references, so a theme change
   * needs no re-render and the result can be cached independent of theme.
   */
  themeAgnostic: boolean
}

// ---------------------------------------------------------------------------
// beautiful-mermaid (preferred)
// ---------------------------------------------------------------------------

type RenderMermaidSVG = (text: string, options?: RenderOptions) => string

let beautifulPromise: Promise<RenderMermaidSVG> | null = null
let beautifulSync: RenderMermaidSVG | null = null

function loadBeautiful(): Promise<RenderMermaidSVG> {
  beautifulPromise ??= import('beautiful-mermaid').then(mod => {
    beautifulSync = mod.renderMermaidSVG
    return mod.renderMermaidSVG
  })
  return beautifulPromise
}

/**
 * Colors are handed over as `var(--token)` references, which is the whole reason
 * this engine is preferred: the browser resolves them, so light/dark switches
 * apply for free and Jean's `oklch()` light-theme tokens never have to be
 * converted for a color library to chew on.
 */
const BEAUTIFUL_OPTIONS: RenderOptions = {
  bg: 'var(--background)',
  fg: 'var(--foreground)',
  // The diagram sits on a `bg-muted` card, so node fill and edge-label backing
  // must match that, not the page background.
  surface: 'var(--secondary)',
  border: 'var(--border)',
  muted: 'var(--muted-foreground)',
  line: 'var(--primary)',
  accent: 'var(--primary)',
  transparent: true,
  // Library default is 40px, which reads as a padded poster when the diagram
  // sits inline between chat paragraphs. 8px is enough for arrowheads/strokes
  // without a band of empty canvas around small flowcharts.
  padding: 8,
}

// beautiful-mermaid unconditionally injects `@import url(fonts.googleapis.com…)`
// for Inter — it ignores the `font` option for this — which would make every
// diagram fire an outbound request from the desktop app and fail offline. Strip
// it and let the SVG inherit Jean's own font stack instead.
const GOOGLE_FONT_IMPORT_RE =
  /@import\s+url\((['"]?)https:\/\/fonts\.googleapis\.com[^)]*\1\)\s*;/g

function stripRemoteFonts(svg: string): string {
  return svg.replace(GOOGLE_FONT_IMPORT_RE, '')
}

function renderWithBeautiful(
  render: RenderMermaidSVG,
  source: string
): RenderedDiagram {
  const svg = stripRemoteFonts(render(source, BEAUTIFUL_OPTIONS))
  // A header it accepts but a body it can't lay out yields a technically valid
  // but empty SVG. Treat that as a failure so we fall through to mermaid rather
  // than showing an empty box.
  if (!/<(rect|path|circle|polygon|ellipse|line|text)\b/.test(svg)) {
    throw new Error('beautiful-mermaid produced an empty diagram')
  }
  return { svg, engine: 'beautiful-mermaid', themeAgnostic: true }
}

/**
 * Synchronous render when beautiful-mermaid is already loaded and supports the
 * diagram — lets a block paint its SVG on first commit with no loading flash.
 * Returns null when the module isn't loaded yet or the diagram isn't supported.
 */
export function tryRenderSync(source: string): RenderedDiagram | null {
  if (!beautifulSync) {
    void loadBeautiful()
    return null
  }
  try {
    return renderWithBeautiful(beautifulSync, source)
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// mermaid (fallback, for diagram types beautiful-mermaid doesn't implement)
// ---------------------------------------------------------------------------

let mermaidPromise: Promise<Mermaid> | null = null

function loadMermaid(): Promise<Mermaid> {
  mermaidPromise ??= import('mermaid').then(mod => mod.default)
  return mermaidPromise
}

// Upstream mermaid bakes concrete colors into the SVG and runs its own
// lighten/darken math over them, so unlike beautiful-mermaid it cannot consume
// `var(--token)`. Map each mermaid theme slot to the closest Jean token and
// resolve them per render.
const MERMAID_TOKENS = {
  nodeFill: '--secondary',
  altFill: '--muted',
  tertiaryFill: '--accent',
  border: '--border',
  text: '--foreground',
  mutedText: '--muted-foreground',
  line: '--primary',
  background: '--background',
} as const

let srgbContext: CanvasRenderingContext2D | null | undefined

// Normalize any CSS color to an sRGB rgb()/rgba() string. Jean's light theme
// tokens are `oklch(...)` and getComputedStyle preserves that color space, but
// mermaid's color math (khroma) only understands hex/rgb/hsl — passing oklch
// through makes initialize() throw `Unsupported color format`, so every diagram
// on this path would fail in light mode. Painting one pixel and reading the
// backing store back forces the conversion; assigning fillStyle alone preserves
// the original color space.
function toSrgb(color: string): string {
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

function resolveToken(probe: HTMLElement, name: string): string {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim()
  // Assigning the token to a real color property makes the browser compute a
  // concrete color; `currentColor` keeps us themed if a token ever goes missing.
  probe.style.color = raw || 'currentColor'
  return toSrgb(getComputedStyle(probe).color)
}

function buildMermaidConfig(): MermaidConfig {
  const probe = document.createElement('span')
  probe.style.position = 'absolute'
  probe.style.visibility = 'hidden'
  probe.style.pointerEvents = 'none'
  document.body.appendChild(probe)
  const token = (name: string) => resolveToken(probe, name)

  const background = token(MERMAID_TOKENS.background)
  const nodeFill = token(MERMAID_TOKENS.nodeFill)
  const altFill = token(MERMAID_TOKENS.altFill)
  const border = token(MERMAID_TOKENS.border)
  const text = token(MERMAID_TOKENS.text)
  const mutedText = token(MERMAID_TOKENS.mutedText)
  const line = token(MERMAID_TOKENS.line)
  const tertiaryFill = token(MERMAID_TOKENS.tertiaryFill)
  probe.remove()

  return {
    startOnLoad: false,
    // Diagram source is model output, which routinely echoes fetched pages,
    // issue text and repo files. `strict` is also what makes mermaid DOMPurify
    // its own output before we insert it (see mermaidAPI's serializeSvg — the
    // sanitize pass is skipped for `loose`/`sandbox`), so relaxing this to allow
    // in-diagram HTML or click handlers would disable sanitization on markup
    // derived from untrusted text. Not worth interactive diagrams.
    securityLevel: 'strict',
    // Without this, mermaid appends its own "Syntax error" bomb graphic to the
    // DOM on failure — we render our own fallback instead.
    suppressErrorRendering: true,
    fontFamily: 'inherit',
    theme: 'base',
    // Absolute size, not 100% of the chat column. `useMaxWidth` stretches the
    // SVG to the card width and turns mermaid's own canvas padding into a slab
    // of empty gray around a small pie/gantt/etc.
    flowchart: { useMaxWidth: false, padding: 8 },
    gantt: { useMaxWidth: false },
    pie: { useMaxWidth: false },
    gitGraph: { useMaxWidth: false },
    mindmap: { useMaxWidth: false },
    journey: { useMaxWidth: false },
    timeline: { useMaxWidth: false },
    themeVariables: {
      darkMode: document.documentElement.classList.contains('dark'),
      background,
      primaryColor: nodeFill,
      primaryTextColor: text,
      primaryBorderColor: border,
      secondaryColor: altFill,
      secondaryTextColor: text,
      secondaryBorderColor: border,
      tertiaryColor: tertiaryFill,
      tertiaryTextColor: text,
      tertiaryBorderColor: border,
      mainBkg: nodeFill,
      nodeBorder: border,
      textColor: text,
      titleColor: text,
      labelColor: text,
      labelTextColor: text,
      classText: text,
      lineColor: line,
      defaultLinkColor: line,
      linkColor: line,
      edgeLabelBackground: altFill,
      clusterBkg: altFill,
      clusterBorder: border,
      labelBoxBkgColor: nodeFill,
      labelBoxBorderColor: border,
      loopTextColor: text,
      noteBkgColor: altFill,
      noteBorderColor: border,
      noteTextColor: text,
      actorBkg: nodeFill,
      actorBorder: border,
      actorTextColor: text,
      actorLineColor: mutedText,
      signalColor: line,
      signalTextColor: text,
      sequenceNumberColor: background,
      sectionBkgColor: nodeFill,
      sectionBkgColor2: altFill,
      altSectionBkgColor: background,
      altBackground: nodeFill,
      taskTextColor: text,
      taskTextOutsideColor: text,
      taskTextLightColor: text,
      compositeBackground: nodeFill,
      compositeBorder: border,
      fillType0: nodeFill,
      fillType1: altFill,
      fillType2: tertiaryFill,
      attributeBackgroundColorOdd: nodeFill,
      attributeBackgroundColorEven: altFill,
    },
  }
}

/**
 * Render a diagram, preferring beautiful-mermaid and falling back to mermaid.
 * Rejects only when neither engine can render the source.
 */
export async function renderDiagram(
  source: string,
  renderId: string
): Promise<RenderedDiagram> {
  try {
    return renderWithBeautiful(await loadBeautiful(), source)
  } catch {
    // Unsupported diagram type (or a body beautiful-mermaid can't lay out) —
    // let upstream mermaid try, and let its error surface if it fails too.
    const mermaid = await loadMermaid()
    mermaid.initialize(buildMermaidConfig())
    // parse() first so invalid diagrams fail before layout work. Both parse()
    // and render() go through mermaid's own internal execution queue, so
    // concurrent blocks can't interleave — no queue of our own.
    await mermaid.parse(source)
    const { svg } = await mermaid.render(renderId, source)
    return { svg, engine: 'mermaid', themeAgnostic: false }
  }
}

// Mermaid parse errors append the grammar's full expected-token list
// ("Expecting 'SQE', 'DOUBLECIRCLEEND', 'PE', …"), which is a wall of noise next
// to the source we already show. Keep the location + caret lines, which are the
// part that tells the user where the diagram went wrong.
export function summarizeRenderError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  const trimmed = raw.split(/\bExpecting\b/)[0]?.trimEnd() || raw
  return trimmed.length > 300 ? `${trimmed.slice(0, 300)}…` : trimmed
}

/** Natural pixel size from an SVG string's root attributes, for zoom-to-fit. */
export function parseSvgSize(
  svg: string
): { width: number; height: number } | null {
  const viewBox = svg.match(/viewBox="([\d.\s-]+)"/)?.[1]
  if (viewBox) {
    const parts = viewBox.trim().split(/\s+/).map(Number)
    const width = parts[2]
    const height = parts[3]
    if (width && height && Number.isFinite(width) && Number.isFinite(height)) {
      return { width, height }
    }
  }
  const width = Number(svg.match(/width="(\d+(?:\.\d+)?)"/)?.[1])
  const height = Number(svg.match(/height="(\d+(?:\.\d+)?)"/)?.[1])
  return width && height ? { width, height } : null
}

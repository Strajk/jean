import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Check, Code, Copy, Download, Image, Maximize2, Workflow } from 'lucide-react'
import { toast } from 'sonner'
import { copyToClipboard } from '@/lib/clipboard'
import { copyDiagramPng, saveDiagramPng } from '@/lib/mermaid-export'
import { cn } from '@/lib/utils'
import { useTheme } from '@/hooks/use-theme'
import {
  useResolvedSyntaxTheme,
  useSyntaxHighlighting,
} from '@/hooks/useSyntaxHighlighting'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import {
  renderDiagram,
  summarizeRenderError,
  tryRenderSync,
  type RenderedDiagram,
} from '@/lib/mermaid-render'
import { MermaidViewer } from './MermaidViewer'

// Rendering is not free (parse + layout + serialize). Chat re-renders the message
// list constantly and messages unmount when scrolled far away, so cache finished
// SVGs for the lifetime of the window.
const svgCache = new Map<string, RenderedDiagram>()

// beautiful-mermaid output is themed with `var(--token)` references, so it is
// valid for every theme and keyed on source alone. Upstream mermaid bakes colors
// in, so those results have to be keyed per theme.
function cacheKeyFor(source: string, themeKey: string, themeAgnostic: boolean) {
  return themeAgnostic ? `agnostic::${source}` : `${themeKey}::${source}`
}

type RenderState =
  | { status: 'pending' }
  | { status: 'rendered'; result: RenderedDiagram }
  | { status: 'failed'; message: string }

/** Render once the block scrolls into view (and stay rendered afterwards). */
function useHasBeenVisible(ref: React.RefObject<HTMLElement | null>) {
  // Deferring to visibility is an optimization for long transcripts, not a
  // requirement — where IntersectionObserver is missing (jsdom under test),
  // render eagerly rather than never.
  const [visible, setVisible] = useState(
    () => typeof IntersectionObserver === 'undefined'
  )

  useEffect(() => {
    const el = ref.current
    if (!el || visible) return
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      setVisible(true)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, visible])

  return visible
}

export const MermaidBlock = memo(function MermaidBlock({
  source,
}: {
  source: string
}) {
  const { theme } = useTheme()
  // `theme` can be 'system', so read the class the ThemeProvider actually
  // applied — that's what mermaid's baked-in colors correspond to.
  const themeKey = `${theme}:${document.documentElement.classList.contains('dark') ? 'dark' : 'light'}`

  const reactId = useId()
  // Mermaid uses this as an SVG element id, so strip everything that isn't valid
  // in one (React's useId contains colons).
  const renderId = useMemo(
    () => `jean-mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`,
    [reactId]
  )

  const rootRef = useRef<HTMLDivElement>(null)
  const isVisible = useHasBeenVisible(rootRef)
  const [state, setState] = useState<RenderState>(() => {
    const cached =
      svgCache.get(cacheKeyFor(source, themeKey, true)) ??
      svgCache.get(cacheKeyFor(source, themeKey, false))
    if (cached) return { status: 'rendered', result: cached }
    // Once beautiful-mermaid is loaded its render is synchronous, so a supported
    // diagram can paint on first commit with no "Rendering…" flash.
    const sync = tryRenderSync(source)
    return sync ? { status: 'rendered', result: sync } : { status: 'pending' }
  })
  const [showSource, setShowSource] = useState(false)
  const [viewerOpen, setViewerOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [copiedPng, setCopiedPng] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [copyingPng, setCopyingPng] = useState(false)

  useEffect(() => {
    const cached =
      svgCache.get(cacheKeyFor(source, themeKey, true)) ??
      svgCache.get(cacheKeyFor(source, themeKey, false))
    if (cached) {
      // Returning the same state object makes React bail out of the re-render.
      // Without this, a theme toggle re-runs this effect (themeKey dep), hits
      // the cache, and still hands dangerouslySetInnerHTML a fresh state object
      // — rewriting identical SVG markup into the DOM for every visible diagram.
      setState(prev =>
        prev.status === 'rendered' && prev.result === cached
          ? prev
          : { status: 'rendered', result: cached }
      )
      return
    }
    if (!isVisible) return

    let current = true
    void (async () => {
      try {
        const result = await renderDiagram(source, renderId)
        svgCache.set(
          cacheKeyFor(source, themeKey, result.themeAgnostic),
          result
        )
        if (!current) return
        setState(prev =>
          prev.status === 'rendered' && prev.result === result
            ? prev
            : { status: 'rendered', result }
        )
      } catch (error) {
        if (!current) return
        setState({ status: 'failed', message: summarizeRenderError(error) })
      }
    })()
    return () => {
      current = false
    }
  }, [source, themeKey, isVisible, renderId])

  const handleCopy = useCallback(() => {
    void copyToClipboard(source)
    toast.success('Copied diagram source')
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }, [source])

  const handleExportPng = useCallback(async () => {
    if (state.status !== 'rendered' || exporting) return
    setExporting(true)
    try {
      const result = await saveDiagramPng(state.result.svg)
      if (result === 'saved') toast.success('Exported PNG')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to export PNG')
    } finally {
      setExporting(false)
    }
  }, [state, exporting])

  const handleCopyPng = useCallback(async () => {
    if (state.status !== 'rendered' || copyingPng) return
    setCopyingPng(true)
    try {
      await copyDiagramPng(state.result.svg)
      toast.success('Copied PNG')
      setCopiedPng(true)
      setTimeout(() => setCopiedPng(false), 2000)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to copy PNG')
    } finally {
      setCopyingPng(false)
    }
  }, [state, copyingPng])

  const isRendered = state.status === 'rendered'
  const sourceVisible = showSource || state.status === 'failed'

  return (
    // `w-fit` shrink-wraps the card to the SVG. A full-width muted slab around a
    // 300px flowchart was most of what read as "padding" in chat.
    <div
      ref={rootRef}
      className="relative my-3 w-fit min-w-0 max-w-full overflow-hidden rounded-lg border border-border bg-muted"
    >
      {/* Compact icon toolbar, no language label — that word was leftover air
          around small inline diagrams. */}
      <div className="flex items-center justify-end gap-0 pr-0.5 pt-0.5">
        {isRendered && (
          <>
            <IconButton
              label={showSource ? 'Show diagram' : 'Show source'}
              pressed={showSource}
              onClick={() => setShowSource(v => !v)}
            >
              {showSource ? (
                <Workflow className="size-3" />
              ) : (
                <Code className="size-3" />
              )}
            </IconButton>
            <IconButton
              label="Open fullscreen"
              onClick={() => setViewerOpen(true)}
            >
              <Maximize2 className="size-3" />
            </IconButton>
            <IconButton
              label="Copy PNG"
              onClick={() => void handleCopyPng()}
              disabled={copyingPng}
            >
              {copiedPng ? (
                <Check className="size-3" />
              ) : (
                <Image className="size-3" />
              )}
            </IconButton>
            <IconButton
              label="Export PNG"
              onClick={() => void handleExportPng()}
              disabled={exporting}
            >
              <Download className="size-3" />
            </IconButton>
          </>
        )}
        <IconButton label="Copy diagram source" onClick={handleCopy}>
          {copied ? (
            <Check className="size-3" />
          ) : (
            <Copy className="size-3" />
          )}
        </IconButton>
      </div>

      {state.status === 'failed' && (
        <div className="px-2 pt-1 text-xs text-destructive">
          <div>Could not render this diagram</div>
          {/* Monospace + preserved whitespace so mermaid's `----^` caret still
              lines up under the offending token. */}
          <pre className="mt-0.5 max-w-full overflow-x-auto whitespace-pre font-mono text-[0.9em] opacity-80">
            {state.message}
          </pre>
        </div>
      )}

      {isRendered && !sourceVisible && (
        <div className="overflow-x-auto px-1.5 pb-1.5">
          <button
            type="button"
            aria-label="Open diagram fullscreen"
            onClick={() => setViewerOpen(true)}
            className="block cursor-zoom-in [&_svg]:block [&_svg]:h-auto [&_svg]:w-auto [&_svg]:max-w-full"
            dangerouslySetInnerHTML={{ __html: state.result.svg }}
          />
        </div>
      )}

      {state.status === 'pending' && (
        <div className="flex min-h-12 items-center px-2 pb-2 pt-1 text-xs text-muted-foreground">
          Rendering diagram…
        </div>
      )}

      {sourceVisible && <HighlightedMermaidSource source={source} />}

      {isRendered && (
        <MermaidViewer
          open={viewerOpen}
          onOpenChange={setViewerOpen}
          svg={state.result.svg}
          source={source}
        />
      )}
    </div>
  )
})

function IconButton({
  label,
  pressed,
  onClick,
  disabled,
  children,
}: {
  label: string
  pressed?: boolean
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={pressed}
          onClick={onClick}
          disabled={disabled}
          className={cn(
            'cursor-pointer rounded-md p-1 text-muted-foreground opacity-50 transition-opacity hover:bg-background/80 hover:text-foreground hover:opacity-100 disabled:cursor-progress disabled:opacity-30',
            pressed && 'opacity-100'
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

function HighlightedMermaidSource({ source }: { source: string }) {
  const syntaxTheme = useResolvedSyntaxTheme()
  const { html, error } = useSyntaxHighlighting(source, 'mermaid', syntaxTheme)

  if (error || !html) {
    return (
      <pre className="max-w-full overflow-x-auto px-2 pb-2 pt-1 text-sm">
        <code className="language-mermaid">{source}</code>
      </pre>
    )
  }

  return (
    <div
      className="max-w-full overflow-x-auto px-2 pb-2 pt-1 text-sm font-mono [&_code]:!bg-transparent [&_pre]:!m-0 [&_pre]:!bg-transparent [&_pre]:!p-0"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

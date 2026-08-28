import { useCallback, useMemo, useState } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import * as VisuallyHidden from '@radix-ui/react-visually-hidden'
import {
  Check,
  Copy,
  Download,
  Image,
  Maximize,
  Minus,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { copyToClipboard } from '@/lib/clipboard'
import { copyDiagramPng, saveDiagramPng } from '@/lib/mermaid-export'
import { cn } from '@/lib/utils'
import { parseSvgSize } from '@/lib/mermaid-render'
import { ZOOM_PRESETS, useDiagramPanZoom } from '@/hooks/useDiagramPanZoom'

/**
 * Full-viewport diagram viewer.
 *
 * Deliberately built on the Radix dialog primitives rather than Jean's
 * `DialogContent`: that wrapper hardcodes `sm:max-w-lg`, and a `max-w-none` in
 * the consumer's className can't override a `sm:` variant — so a "fullscreen"
 * viewer built on it ends up 512px wide, i.e. narrower than the inline diagram
 * it was opened from. Here the content is simply `inset-0`.
 */
export function MermaidViewer({
  open,
  onOpenChange,
  svg,
  source,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  svg: string
  source: string
}) {
  const [copied, setCopied] = useState(false)
  const [copiedPng, setCopiedPng] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [copyingPng, setCopyingPng] = useState(false)
  const contentSize = useMemo(() => parseSvgSize(svg), [svg])
  const {
    viewportRef,
    view,
    dragging,
    spaceHeld,
    transformStyle,
    fitToViewport,
    reset,
    zoomByStep,
    zoomToPercent,
    handlers,
  } = useDiagramPanZoom({
    active: open,
    contentWidth: contentSize?.width ?? null,
    contentHeight: contentSize?.height ?? null,
    keyboardShortcuts: true,
    // Open showing the whole diagram. Opening at 1:1 is what made the old viewer
    // feel worse than the inline render for anything wide.
    fitOnActivate: true,
  })

  const handleCopy = useCallback(() => {
    void copyToClipboard(source)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }, [source])

  const handleExportPng = useCallback(async () => {
    if (exporting) return
    setExporting(true)
    try {
      const result = await saveDiagramPng(svg)
      if (result === 'saved') toast.success('Exported PNG')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to export PNG')
    } finally {
      setExporting(false)
    }
  }, [svg, exporting])

  const handleCopyPng = useCallback(async () => {
    if (copyingPng) return
    setCopyingPng(true)
    try {
      await copyDiagramPng(svg)
      toast.success('Copied PNG')
      setCopiedPng(true)
      setTimeout(() => setCopiedPng(false), 2000)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to copy PNG')
    } finally {
      setCopyingPng(false)
    }
  }, [svg, copyingPng])

  const percent = Math.round(view.scale * 100)

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        {/* Fully opaque, unlike Jean's usual dimmed modal overlay: a diagram is
            studied, not glanced at, and chat text ghosting through the middle of
            a graph reads as visual noise. */}
        <DialogPrimitive.Overlay className="fixed inset-0 z-[70] bg-background data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content className="fixed inset-0 z-[70] flex flex-col outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0">
          <VisuallyHidden.Root>
            <DialogPrimitive.Title>Mermaid diagram</DialogPrimitive.Title>
            <DialogPrimitive.Description>
              Trackpad scrolls to pan, pinch or mouse-wheel zooms toward the
              cursor, drag or space-drag pans, double-click zooms in.
            </DialogPrimitive.Description>
          </VisuallyHidden.Root>

          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-2 py-1.5">
            <div className="flex items-center gap-0.5">
              <ViewerButton label="Zoom out" onClick={() => zoomByStep('out')}>
                <Minus className="size-4" />
              </ViewerButton>
              {/* The readout doubles as the preset picker — clicking it cycles
                  through fixed zoom levels, which is quicker than repeatedly
                  stepping when you want a specific magnification. */}
              <select
                aria-label="Zoom level"
                value={
                  ZOOM_PRESETS.includes(
                    percent as (typeof ZOOM_PRESETS)[number]
                  )
                    ? String(percent)
                    : 'custom'
                }
                onChange={event => zoomToPercent(Number(event.target.value))}
                className="cursor-pointer rounded-md bg-transparent px-1.5 py-1 text-xs tabular-nums text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {!ZOOM_PRESETS.includes(
                  percent as (typeof ZOOM_PRESETS)[number]
                ) && (
                  <option value="custom" disabled>
                    {percent}%
                  </option>
                )}
                {ZOOM_PRESETS.map(preset => (
                  <option key={preset} value={preset}>
                    {preset}%
                  </option>
                ))}
              </select>
              <ViewerButton label="Zoom in" onClick={() => zoomByStep('in')}>
                <Plus className="size-4" />
              </ViewerButton>
              <ViewerButton label="Fit to screen" onClick={fitToViewport}>
                <Maximize className="size-4" />
              </ViewerButton>
              <ViewerButton label="Actual size" onClick={reset}>
                <RotateCcw className="size-4" />
              </ViewerButton>
              <span className="ml-2 hidden text-[11px] text-muted-foreground/70 sm:inline">
                Scroll to pan · pinch to zoom
              </span>
            </div>

            <div className="flex items-center gap-0.5">
              <ViewerButton
                label="Copy PNG"
                onClick={() => void handleCopyPng()}
                disabled={copyingPng}
              >
                {copiedPng ? (
                  <Check className="size-4" />
                ) : (
                  <Image className="size-4" />
                )}
              </ViewerButton>
              <ViewerButton
                label="Export PNG"
                onClick={() => void handleExportPng()}
                disabled={exporting}
              >
                <Download className="size-4" />
              </ViewerButton>
              <ViewerButton label="Copy diagram source" onClick={handleCopy}>
                {copied ? (
                  <Check className="size-4" />
                ) : (
                  <Copy className="size-4" />
                )}
              </ViewerButton>
              <DialogPrimitive.Close asChild>
                <ViewerButton label="Close">
                  <X className="size-4" />
                </ViewerButton>
              </DialogPrimitive.Close>
            </div>
          </div>

          <div
            ref={viewportRef}
            className={cn(
              'min-h-0 flex-1 touch-none overflow-hidden',
              dragging || spaceHeld ? 'cursor-grabbing' : 'cursor-grab'
            )}
            style={{
              // Fixed canvas grid — a "this is a board" cue, not a scaled layer.
              backgroundImage:
                'radial-gradient(circle, var(--border) 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
            {...handlers}
          >
            <div className="flex h-full w-full items-center justify-center">
              <div
                role="img"
                aria-label="Mermaid diagram"
                className="select-none [&_svg]:block [&_svg]:h-auto [&_svg]:max-h-none [&_svg]:max-w-none"
                style={transformStyle}
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

function ViewerButton({
  label,
  onClick,
  children,
  disabled,
  ...props
}: {
  label: string
  onClick?: () => void
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="cursor-pointer rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-progress disabled:opacity-50"
      {...props}
    >
      {children}
    </button>
  )
}

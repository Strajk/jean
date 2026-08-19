// [strajk-fork] Public read-only transcript share. See xx-session-share.md.
import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Loader2, Share2 } from 'lucide-react'
import { toast } from 'sonner'
import { copyToClipboard } from '@/lib/clipboard'
import { useUIStore } from '@/store/ui-store'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  createSessionShare,
  revokeSessionShare,
  sessionShareQueryKey,
  useSessionShare,
} from '@/services/session-share'
import {
  SHARE_TTL_OPTIONS,
  type SessionShareInfo,
  type ShareTtl,
} from '@/types/session-share'
import { cn } from '@/lib/utils'

function ingressLabel(share: SessionShareInfo): string {
  switch (share.ingress) {
    case 'funnel':
      return 'Tailscale Funnel'
    case 'cloudflare':
      return 'Cloudflare Tunnel'
    case 'local':
      return 'Local only — not reachable by colleagues'
  }
}

export function ShareTranscriptDialog() {
  const sessionId = useUIStore(state => state.shareTranscriptSessionId)
  const setSessionId = useUIStore(state => state.setShareTranscriptSessionId)
  const queryClient = useQueryClient()
  const { data: existing, isLoading } = useSessionShare(sessionId)
  const [ttl, setTtl] = useState<ShareTtl>('24h')
  const [cloudflareHost, setCloudflareHost] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (existing?.ttl) setTtl(existing.ttl)
  }, [existing?.ttl])

  const close = useCallback(() => setSessionId(null), [setSessionId])

  const handleCreate = useCallback(async () => {
    if (!sessionId) return
    setBusy(true)
    try {
      const share = await createSessionShare({
        sessionId,
        ttl,
        cloudflareBaseUrl: cloudflareHost.trim() || undefined,
      })
      queryClient.setQueryData(sessionShareQueryKey(sessionId), share)
      await copyToClipboard(share.url)
      setCopied(true)
      toast.success('Share link copied')
      if (share.warning) {
        toast.message(share.warning)
      }
    } catch (error) {
      toast.error(
        `Could not share transcript: ${error instanceof Error ? error.message : String(error)}`
      )
    } finally {
      setBusy(false)
    }
  }, [cloudflareHost, queryClient, sessionId, ttl])

  const handleCopy = useCallback(async () => {
    if (!existing?.url) return
    try {
      await copyToClipboard(existing.url)
      setCopied(true)
      toast.success('Share link copied')
    } catch {
      toast.error('Failed to copy link')
    }
  }, [existing?.url])

  const handleUnshare = useCallback(async () => {
    if (!sessionId) return
    setBusy(true)
    try {
      await revokeSessionShare(sessionId)
      queryClient.setQueryData(sessionShareQueryKey(sessionId), null)
      toast.success('Share link revoked')
    } catch (error) {
      toast.error(
        `Could not unshare: ${error instanceof Error ? error.message : String(error)}`
      )
    } finally {
      setBusy(false)
    }
  }, [queryClient, sessionId])

  return (
    <Dialog open={sessionId !== null} onOpenChange={open => !open && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Share2 className="h-4 w-4" />
            Share transcript
          </DialogTitle>
          <DialogDescription>
            Read-only page for colleagues via your Cloudflare tunnel
            (jean.strajk.me). Not web access. Jean must stay open.
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Checking share status…
          </div>
        ) : (
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label>Keep the link alive</Label>
              <div className="grid grid-cols-2 gap-2">
                {SHARE_TTL_OPTIONS.map(option => (
                  <button
                    key={option.value}
                    type="button"
                    className={cn(
                      'rounded-md border px-3 py-2 text-left text-sm',
                      ttl === option.value
                        ? 'border-foreground bg-accent'
                        : 'border-border hover:bg-accent/50'
                    )}
                    onClick={() => setTtl(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {existing && (
              <div className="grid gap-2">
                <Label htmlFor="share-url">Public link</Label>
                <div className="flex gap-2">
                  <Input
                    id="share-url"
                    readOnly
                    value={existing.url}
                    className="font-mono text-xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => void handleCopy()}
                    aria-label="Copy share link"
                  >
                    {copied ? (
                      <Check className="h-4 w-4" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {ingressLabel(existing)}
                </p>
                {existing.warning && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    {existing.warning}
                  </p>
                )}
              </div>
            )}

            {(!existing || existing.ingress === 'local') && (
              <div className="grid gap-2">
                <Label htmlFor="cf-host">
                  Public hostname
                  <span className="ml-1 font-normal text-muted-foreground">
                    only if auto-detect misses your tunnel
                  </span>
                </Label>
                <Input
                  id="cf-host"
                  placeholder="https://jean.strajk.me"
                  value={cloudflareHost}
                  onChange={event => setCloudflareHost(event.target.value)}
                />
              </div>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          {existing ? (
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={() => void handleUnshare()}
            >
              Unshare
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={close}>
              Close
            </Button>
            <Button
              type="button"
              disabled={busy || !sessionId}
              onClick={() => void handleCreate()}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {existing ? 'New link' : 'Share and copy'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

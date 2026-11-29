import { useCallback, useEffect, useRef, useState } from 'react'
import { CopyIcon, Loader2Icon, RefreshCwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ApiError } from '@/lib/api/client'
import { copyText } from '@/features/marketing/clipboard'
import { QrImage } from '@/features/marketing/components/qr-dialog'
import { createPreviewLink, revokePreviewLinks, type PreviewLink } from './phone-preview-api'

/*
 * B22c "Preview on your phone": a share link to this document's draft that opens without signing
 * in (24 hours), with a QR code to scan, the link to copy, and "Stop all links".
 */

type State =
  | { status: 'creating' }
  | { status: 'ready'; link: PreviewLink }
  | { status: 'stopping'; link: PreviewLink }
  | { status: 'stopped' }
  | { status: 'error'; message: string; link: PreviewLink | null }

const UNAVAILABLE = 'This can’t be opened on the store yet: it needs a store address (Settings & domains), and a product page part needs a live product to show it on.'

function messageOf(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback
  // 422 PREVIEW_UNAVAILABLE: no place on the store (no domain, a global section, no live product).
  if (error.code === 'PREVIEW_UNAVAILABLE') return UNAVAILABLE
  return error.message || fallback
}

function until(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

export function PhonePreviewDialog({ documentId, onClose }: { documentId: string; onClose: () => void }) {
  const [state, setState] = useState<State>({ status: 'creating' })
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  // The state is `creating` before this runs (first open, or `again`).
  const create = useCallback(async () => {
    try {
      const link = await createPreviewLink(documentId)
      if (alive.current) setState({ status: 'ready', link })
    } catch (error) {
      if (alive.current) setState({ status: 'error', message: messageOf(error, 'Couldn’t make a preview link. Try again.'), link: null })
    }
  }, [documentId])

  const stop = async (link: PreviewLink | null) => {
    if (link) setState({ status: 'stopping', link })
    try {
      await revokePreviewLinks(documentId)
      if (alive.current) setState({ status: 'stopped' })
    } catch (error) {
      if (alive.current) setState({ status: 'error', message: messageOf(error, 'Couldn’t stop the links. Try again.'), link })
    }
  }

  const again = () => {
    setState({ status: 'creating' })
    void create()
  }

  // One new link each time the dialog opens (once, also under StrictMode's double effects).
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void create()
  }, [create])

  const link = state.status === 'ready' || state.status === 'stopping' || state.status === 'error' ? (state.link ?? null) : null

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm" data-testid="phone-preview-dialog">
        <DialogHeader>
          <DialogTitle>Preview on your phone</DialogTitle>
          <DialogDescription>Scan the code with your phone’s camera to see this draft as shoppers would. Anyone with the link can see this draft for 24 hours, without signing in. Shoppers still see your published page.</DialogDescription>
        </DialogHeader>

        {state.status === 'creating' && (
          <p role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" aria-hidden /> Making a link…
          </p>
        )}
        {link && (
          <div className="flex flex-col items-center gap-3">
            <QrImage text={link.url} label="QR code of the preview link" className="w-full max-w-56 rounded-md border" />
            <div className="flex w-full gap-2">
              <Input readOnly value={link.url} aria-label="Preview link" className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
              <Button type="button" variant="outline" onClick={() => void copyText(link.url)}>
                <CopyIcon data-icon="inline-start" /> Copy
              </Button>
            </div>
            <p className="text-xs text-muted-foreground" data-testid="phone-preview-expiry">
              Works until {until(link.expires_at)}
            </p>
          </div>
        )}
        {state.status === 'stopped' && (
          <p role="status" className="py-6 text-center text-sm">
            All preview links of this page are stopped. They show the published page now.
          </p>
        )}
        {state.status === 'error' && (
          <p role="alert" className="text-sm text-destructive">
            {state.message}
          </p>
        )}

        <DialogFooter>
          {(state.status === 'stopped' || (state.status === 'error' && !state.link)) && (
            <Button type="button" variant="outline" onClick={again}>
              <RefreshCwIcon data-icon="inline-start" /> {state.status === 'stopped' ? 'New link' : 'Try again'}
            </Button>
          )}
          {link && (
            <Button type="button" variant="outline" className="text-destructive" disabled={state.status === 'stopping'} onClick={() => void stop(link)}>
              {state.status === 'stopping' && <Loader2Icon className="animate-spin" data-icon="inline-start" aria-hidden />} Stop all links
            </Button>
          )}
          <Button type="button" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

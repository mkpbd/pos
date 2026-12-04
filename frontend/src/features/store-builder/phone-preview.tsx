import { useCallback, useEffect, useRef, useState } from 'react'
import { CopyIcon, Loader2Icon, RefreshCwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { errorMessage } from '@/i18n/api-errors'
import { currentI18n, translate, useT } from '@/i18n/use-i18n'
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

function messageOf(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback
  // 422 PREVIEW_UNAVAILABLE: no place on the store (no domain, a global section, no live product).
  if (error.code === 'PREVIEW_UNAVAILABLE') return translate('builderEditor.phone.unavailable')
  return errorMessage(error) || fallback
}

function until(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : currentI18n().dateTime(date, { dateStyle: 'medium', timeStyle: 'short' })
}

export function PhonePreviewDialog({ documentId, onClose }: { documentId: string; onClose: () => void }) {
  const t = useT()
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
      if (alive.current) setState({ status: 'error', message: messageOf(error, translate('builderEditor.phone.makeFailed')), link: null })
    }
  }, [documentId])

  const stop = async (link: PreviewLink | null) => {
    if (link) setState({ status: 'stopping', link })
    try {
      await revokePreviewLinks(documentId)
      if (alive.current) setState({ status: 'stopped' })
    } catch (error) {
      if (alive.current) setState({ status: 'error', message: messageOf(error, translate('builderEditor.phone.stopFailed')), link })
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
          <DialogTitle>{t('builderEditor.phone.label')}</DialogTitle>
          <DialogDescription>{t('builderEditor.phone.desc')}</DialogDescription>
        </DialogHeader>

        {state.status === 'creating' && (
          <p role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" aria-hidden /> {t('builderEditor.phone.making')}
          </p>
        )}
        {link && (
          <div className="flex flex-col items-center gap-3">
            <QrImage text={link.url} label={t('builderEditor.phone.qr')} className="w-full max-w-56 rounded-md border" />
            <div className="flex w-full gap-2">
              <Input readOnly value={link.url} aria-label={t('builderEditor.phone.link')} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
              <Button type="button" variant="outline" onClick={() => void copyText(link.url)}>
                <CopyIcon data-icon="inline-start" /> {t('builderEditor.clip.copy')}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground" data-testid="phone-preview-expiry">
              {t('builderEditor.phone.until', { time: until(link.expires_at) })}
            </p>
          </div>
        )}
        {state.status === 'stopped' && (
          <p role="status" className="py-6 text-center text-sm">
            {t('builderEditor.phone.stopped')}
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
              <RefreshCwIcon data-icon="inline-start" /> {state.status === 'stopped' ? t('builderEditor.phone.newLink') : t('builderEditor.phone.tryAgain')}
            </Button>
          )}
          {link && (
            <Button type="button" variant="outline" className="text-destructive" disabled={state.status === 'stopping'} onClick={() => void stop(link)}>
              {state.status === 'stopping' && <Loader2Icon className="animate-spin" data-icon="inline-start" aria-hidden />} {t('builderEditor.phone.stopAll')}
            </Button>
          )}
          <Button type="button" onClick={onClose}>
            {t('builderEditor.copy.done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

import { useState } from 'react'
import { HistoryIcon, Loader2Icon } from 'lucide-react'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useThemeVersionsQuery, type ThemeVersion } from '@/features/storefront/api'
import { useI18n, useT } from '@/i18n/use-i18n'
import { VERSION_LIMIT } from '@/features/store-builder/publishing-api'
import { PublishWhenFields } from '@/features/store-builder/publishing/publish-when'
import { usePublishWhen, type PublishLater } from '@/features/store-builder/publishing/use-publish-when'

function formatWhen(iso: string | null | undefined, dateTime: (value: Date, options?: Intl.DateTimeFormatOptions) => string): string {
  if (!iso) return ''
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : dateTime(date, { dateStyle: 'medium', timeStyle: 'short' })
}

/**
 * Publish the theme draft with an optional note. B11: with `later` (people who may publish),
 * "Publish now | Publish later" in the store's timezone, and "Cancel it" for a planned publish.
 */
export function ThemePublishDialog({ open, onOpenChange, pending, unsaved, onPublish, later, title }: { open: boolean; onOpenChange: (open: boolean) => void; pending: boolean; unsaved: boolean; onPublish: (note: string | null, options?: { cancelSchedule?: boolean }) => void; later?: PublishLater; title?: string }) {
  const t = useT()
  const [note, setNote] = useState('')
  const when = usePublishWhen(open, later)
  const unsavedText = unsaved ? t('storeTheme.publish.unsaved') : ''
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return
        if (!next) setNote('')
        onOpenChange(next)
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title ?? t('storeTheme.publish.title')}</DialogTitle>
          <DialogDescription>{t(when.scheduling ? 'storeTheme.publish.later' : 'storeTheme.publish.now', { unsaved: unsavedText })}</DialogDescription>
        </DialogHeader>
        <form
          id="theme-publish-form"
          className="flex flex-col gap-2"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            // Portalled, but React still bubbles the submit to the theme form around the dialog.
            e.stopPropagation()
            if (later && when.scheduling) {
              const iso = when.laterInstant()
              if (iso) later.onSchedule(iso, note.trim() || null)
              return
            }
            onPublish(note.trim() || null, when.nowOptions)
          }}
        >
          <PublishWhenFields when={when} noun="theme" />
          <Label htmlFor="theme-publish-note">{t('storeTheme.publish.note')}</Label>
          <Textarea id="theme-publish-note" value={note} maxLength={160} rows={2} placeholder={t('storeTheme.publish.notePlaceholder')} onChange={(e) => setNote(e.target.value)} />
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
            {t('storeTheme.publish.cancel')}
          </Button>
          <Button type="submit" form="theme-publish-form" disabled={pending}>
            {pending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t(when.scheduling ? 'storeTheme.publish.schedule' : 'storeTheme.publish.publish')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** A save found that the draft changed elsewhere (409 DRAFT_CONFLICT). */
export function ThemeConflictDialog({ open, pending, onChoose, title }: { open: boolean; pending: boolean; onChoose: (choice: 'theirs' | 'mine') => void; title?: string }) {
  const t = useT()
  return (
    <AlertDialog open={open}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title ?? t('storeTheme.conflict.title')}</AlertDialogTitle>
          <AlertDialogDescription>{t('storeTheme.conflict.text')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending} onClick={() => onChoose('theirs')}>
            {t('storeTheme.conflict.theirs')}
          </AlertDialogCancel>
          <AlertDialogAction disabled={pending} onClick={() => onChoose('mine')}>
            {t('storeTheme.conflict.mine')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Every published theme; restoring copies one into the draft. */
export function ThemeVersionsDialog({ open, onOpenChange, liveNumber, canRestore, onRestore }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  liveNumber: number | null
  canRestore: boolean
  onRestore: (version: ThemeVersion) => Promise<void>
}) {
  const { t, dateTime } = useI18n()
  const versions = useThemeVersionsQuery(open)
  const [restoring, setRestoring] = useState<ThemeVersion | null>(null)
  const [busy, setBusy] = useState(false)

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <HistoryIcon className="size-5" aria-hidden /> {t('storeTheme.history.title')}
            </DialogTitle>
            <DialogDescription>{t('storeTheme.history.description', { limit: String(VERSION_LIMIT) })}</DialogDescription>
          </DialogHeader>
          {versions.isPending ? (
            <LoadingState rows={3} label={t('storeTheme.history.loading')} />
          ) : versions.error ? (
            <ErrorState title={t('storeTheme.history.loadFailed')} error={versions.error} onRetry={() => void versions.refetch()} />
          ) : versions.data.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{t('storeTheme.history.empty')}</p>
          ) : (
            <ul className="max-h-[60vh] divide-y overflow-y-auto" aria-label={t('storeTheme.history.list')}>
              {versions.data.map((version) => (
                <li key={version.id} className="flex flex-wrap items-center gap-3 py-3" data-testid={`theme-version-${version.number}`}>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 font-medium">
                      {t('storeTheme.history.version', { number: String(version.number) })}
                      {version.number === liveNumber && <Badge variant="success">{t('storeTheme.history.live')}</Badge>}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {formatWhen(version.published_at ?? version.created_at, dateTime)}
                      {version.created_by?.name && ` · ${version.created_by.name}`}
                    </p>
                    {version.note && <p className="mt-0.5 text-sm">{version.note}</p>}
                  </div>
                  {canRestore && (
                    <Button variant="outline" size="sm" onClick={() => setRestoring(version)} aria-label={t('storeTheme.history.restoreLabel', { number: String(version.number) })}>
                      {t('storeTheme.history.restore')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={restoring !== null}
        onOpenChange={(next) => !next && !busy && setRestoring(null)}
        title={t('storeTheme.history.confirmTitle', { number: String(restoring?.number ?? '') })}
        description={t('storeTheme.history.confirmText')}
        confirmLabel={t('storeTheme.history.confirm')}
        destructive={false}
        pending={busy}
        onConfirm={() => {
          if (!restoring) return
          setBusy(true)
          void onRestore(restoring).finally(() => {
            setBusy(false)
            setRestoring(null)
          })
        }}
      />
    </>
  )
}

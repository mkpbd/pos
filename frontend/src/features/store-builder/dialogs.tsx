import { useState } from 'react'
import { CircleAlertIcon, CircleCheckIcon, Loader2Icon, TriangleAlertIcon } from 'lucide-react'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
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
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useT } from '@/i18n/use-i18n'
import { PublishWhenFields } from './publishing/publish-when'
import { usePublishWhen, type PublishLater } from './publishing/use-publish-when'
import { ServerCheckNote } from './check-panel'
import type { PageCheck } from './use-page-check'
import { countsText } from './page-check'
import { safeLinkUrl } from './inline-edit'
import { FirstPublishTip } from './easy/tips'
import { SectionTitle } from './panel-header'

/**
 * B10: the URL prompt of the canvas format bar's Link button. Answers a checked URL, '' (remove
 * the link) or null (cancelled — nothing changes).
 */
export function LinkPrompt({ request, onAnswer }: { request: { url: string | null } | null; onAnswer: (url: string | null) => void }) {
  const t = useT()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [seen, setSeen] = useState<typeof request>(null)
  if (request !== seen) {
    setSeen(request)
    setValue(request?.url ?? '')
    setError(null)
  }
  const save = () => {
    const url = safeLinkUrl(value)
    if (!url) {
      setError(t('builderEditor.link.invalid'))
      return
    }
    onAnswer(url)
  }
  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && onAnswer(null)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{request?.url ? t('builderEditor.link.change') : t('builderEditor.link.add')}</DialogTitle>
          <DialogDescription>{t('builderEditor.link.desc')}</DialogDescription>
        </DialogHeader>
        <form
          id="link-prompt-form"
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <Label htmlFor="link-prompt-url">{t('builderEditor.link.address')}</Label>
          <Input
            id="link-prompt-url"
            value={value}
            maxLength={500}
            autoFocus
            spellCheck={false}
            placeholder={t('builderEditor.link.placeholder')}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'link-prompt-error' : undefined}
            onChange={(e) => {
              setValue(e.target.value)
              setError(null)
            }}
          />
          {error && (
            <p id="link-prompt-error" role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </form>
        <DialogFooter>
          {request?.url && (
            <Button type="button" variant="outline" className="sm:mr-auto" onClick={() => onAnswer('')}>
              {t('builderEditor.link.remove')}
            </Button>
          )}
          <Button type="button" variant="outline" onClick={() => onAnswer(null)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="link-prompt-form">
            {t('builderEditor.link.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** B10: the page check in the publish dialog: "N errors, M warnings", the errors highlighted; it never blocks publishing. */
function PublishCheck({ check, onShowAll }: { check: PageCheck; onShowAll?: () => void }) {
  const t = useT()
  const { counts, issues, server } = check
  const errors = issues.filter((i) => i.severity === 'error')
  const tone = counts.errors > 0 ? 'border-destructive/40 bg-destructive/5' : counts.warnings > 0 ? 'border-warning/40 bg-warning/8' : 'border-border bg-muted/40'
  const Icon = counts.errors > 0 ? CircleAlertIcon : counts.warnings > 0 ? TriangleAlertIcon : CircleCheckIcon
  return (
    <section aria-label={t('builderEditor.pageCheck.section')} className="flex flex-col gap-2" data-testid="publish-check">
      <SectionTitle as="h3">{t('builderEditor.pageCheck.section')}</SectionTitle>
      <div className={`flex flex-col gap-2 rounded-lg border p-3 ${tone}`}>
        <p className="flex items-center gap-2 text-sm font-medium" role="status" aria-live="polite">
          <Icon className={counts.errors > 0 ? 'size-4 text-destructive' : counts.warnings > 0 ? 'size-4 text-warning-soft-foreground' : 'size-4 text-success'} aria-hidden />
          {t('builderEditor.pageCheck.summary', { counts: countsText(counts) })}
        </p>
        {errors.length > 0 && (
          <ul className="flex list-disc flex-col gap-1 pl-6 text-sm text-destructive" aria-label={t('builderEditor.pageCheck.errors')}>
            {errors.slice(0, 3).map((issue) => (
              <li key={issue.key}>{issue.message}</li>
            ))}
            {errors.length > 3 && <li className="list-none">{t('builderEditor.pageCheck.more', { count: errors.length - 3 })}</li>}
          </ul>
        )}
        <ServerCheckNote server={server} onRetry={() => void check.runServer()} />
        {counts.errors > 0 && <p className="text-xs text-muted-foreground">{t('builderEditor.pageCheck.canPublish')}</p>}
        {onShowAll && counts.total > 0 && (
          <Button type="button" variant="link" size="sm" className="h-auto w-fit p-0" onClick={onShowAll}>
            {t('builderEditor.pageCheck.showAll')}
          </Button>
        )}
      </div>
    </section>
  )
}

/**
 * Publish with an optional note; `error` explains why it cannot (problems, empty page). B11: with
 * `later`, "Publish now | Publish later" — later takes a date and time in the store's timezone and
 * puts the page live then, as it is now (./publishing/publish-when.tsx).
 */
export function PublishDialog({ open, onOpenChange, pending, error, onPublish, popup = false, usedOn = null, check, onShowCheck, later }: { open: boolean; onOpenChange: (open: boolean) => void; pending: boolean; error: string | null; onPublish: (note: string | null, options?: { cancelSchedule?: boolean }) => void; popup?: boolean; /** B9: a global section — how many pages show it. */ usedOn?: number | null; /** B10: the page check (summary above the note). */ check?: PageCheck; /** B10: opens the Check page panel. */ onShowCheck?: () => void; /** B11: offer "Publish later". */ later?: PublishLater }) {
  const t = useT()
  const [note, setNote] = useState('')
  const when = usePublishWhen(open, later)
  const noun = usedOn !== null ? t('builderEditor.noun.globalSection') : popup ? t('builderEditor.noun.popup') : t('builderEditor.noun.page')

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setNote('')
        onOpenChange(next)
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{usedOn !== null ? t('builderEditor.publishDlg.titleGlobal') : popup ? t('builderEditor.publishDlg.titlePopup') : t('builderEditor.publishDlg.titlePage')}</DialogTitle>
          <DialogDescription>
            {when.scheduling
              ? t('builderEditor.publishDlg.scheduling', { noun })
              : usedOn !== null
              ? usedOn > 0 ? t('builderEditor.publishDlg.globalCount', { count: usedOn }) : t('builderEditor.publishDlg.globalNone')
              : popup
              ? t('builderEditor.publishDlg.popup')
              : t('builderEditor.publishDlg.page')}
          </DialogDescription>
        </DialogHeader>
        <form
          id="publish-form"
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            if (later && when.scheduling) {
              const iso = when.laterInstant()
              if (iso) later.onSchedule(iso, note.trim() || null)
              return
            }
            onPublish(note.trim() || null, when.nowOptions)
          }}
        >
          {/* B21: the first time, a one-line tip: Check page looks for problems first. */}
          <FirstPublishTip onShowCheck={onShowCheck} />
          {/* B23b: the page check first, then Now / Later, then the note. */}
          {check && <PublishCheck check={check} onShowAll={onShowCheck} />}
          <PublishWhenFields when={when} noun={noun} />
          <div className="flex flex-col gap-2">
            <SectionTitle as="label" htmlFor="publish-note">
              {t('builderEditor.publishDlg.note')}
            </SectionTitle>
            <Textarea id="publish-note" value={note} maxLength={160} onChange={(e) => setNote(e.target.value)} placeholder={t('builderEditor.publishDlg.notePlaceholder')} rows={2} />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="publish-form" disabled={pending}>
            {pending && <Loader2Icon className="animate-spin" aria-hidden />}
            {when.scheduling ? t('builderEditor.publishDlg.schedule') : check && check.counts.errors > 0 ? t('builderEditor.publishDlg.anyway') : t('builderEditor.cmd.publish')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** A save found that the draft changed elsewhere (409). */
export function ConflictDialog({ open, pending, onChoose }: { open: boolean; pending: boolean; onChoose: (choice: 'theirs' | 'mine') => void }) {
  const t = useT()
  return (
    <AlertDialog open={open}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('builderEditor.conflict.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('builderEditor.conflict.body')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending} onClick={() => onChoose('theirs')}>
            {t('builderEditor.conflict.theirs')}
          </AlertDialogCancel>
          <AlertDialogAction disabled={pending} onClick={() => onChoose('mine')}>
            {t('builderEditor.conflict.mine')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Leaving the editor while a change is not saved. */
export function LeaveDialog({ open, onStay, onLeave }: { open: boolean; onStay: () => void; onLeave: () => void }) {
  const t = useT()
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => !next && onStay()}
      title={t('builderEditor.leave.title')}
      description={t('builderEditor.leave.body')}
      confirmLabel={t('builderEditor.leave.confirm')}
      onConfirm={onLeave}
    />
  )
}

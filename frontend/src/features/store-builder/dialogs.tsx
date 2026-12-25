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
import { useDesignT } from './app-design-context'
import { PublishWhenFields } from './publishing/publish-when'
import { usePublishWhen, type PublishLater } from './publishing/use-publish-when'
import { ServerCheckNote } from './check-panel'
import type { PageCheck } from './use-page-check'
import { countsText } from './page-check'
import { safeLinkUrl } from './inline-edit'
import { FirstPublishTip } from './easy/tips'
import { SECTION_TITLE_CLASS, SectionTitle } from './panel-header'
import type { DependencyStatus, PublishDependency } from './publishing/dependencies'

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
  const t = useDesignT()
  const { counts, issues, server } = check
  const errors = issues.filter((i) => i.severity === 'error')
  const mistakes = issues.filter((i) => i.severity !== 'error' && i.publish)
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
        {/* B24b: warnings worth a look before going live (sample text, fake reviews, an ended countdown). */}
        {mistakes.length > 0 && (
          <ul className="flex list-disc flex-col gap-1 pl-6 text-sm text-warning-soft-foreground" aria-label={t('builderEditor.pageCheck.mistakes')} data-testid="publish-check-mistakes">
            {mistakes.slice(0, 3).map((issue) => (
              <li key={issue.key}>{issue.message}</li>
            ))}
            {mistakes.length > 3 && <li className="list-none">{t('builderEditor.pageCheck.more', { count: mistakes.length - 3 })}</li>}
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

/** B24b: one "Also publish" line — "Header (changed)", or why it can't go live from here. */
function dependencyLabel(t: ReturnType<typeof useT>, item: PublishDependency): string {
  if (item.kind === 'global') return t(item.firstTime ? 'builderEditor.publishDlg.dep.globalNew' : 'builderEditor.publishDlg.dep.global', { title: item.title ?? '' })
  return t(`builderEditor.publishDlg.dep.${item.kind}` as const)
}

/**
 * B24b "Also publish": what the page shows that has unpublished changes, as ticked boxes (none
 * ticked while scheduling: they would go live now). Items waiting for approval or planned for
 * later can't be ticked. After a run, each shows Published / Not published.
 */
function AlsoPublish({ items, chosen, onToggle, status, scheduling, noun }: { items: PublishDependency[]; chosen: ReadonlySet<string>; onToggle: (id: string, on: boolean) => void; status: Record<string, DependencyStatus>; scheduling: boolean; noun: string }) {
  const t = useT()
  return (
    <fieldset className="flex flex-col gap-2" data-testid="publish-also">
      <legend className={`mb-1 ${SECTION_TITLE_CLASS}`}>{t('builderEditor.publishDlg.also')}</legend>
      <p className="text-xs text-muted-foreground">{scheduling ? t('builderEditor.publishDlg.alsoLater') : t('builderEditor.publishDlg.alsoNow', { noun })}</p>
      <ul className="flex flex-col gap-1.5">
        {items.map((item) => {
          const state = status[item.id]
          return (
            <li key={item.id} className="flex flex-col gap-0.5">
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 accent-primary"
                  checked={chosen.has(item.id)}
                  disabled={item.blocked !== null || state === 'done' || state === 'busy'}
                  onChange={(e) => onToggle(item.id, e.target.checked)}
                />
                <span className="flex flex-1 flex-wrap items-center gap-x-2">
                  {dependencyLabel(t, item)}
                  {state === 'busy' && <Loader2Icon className="size-3.5 animate-spin" aria-hidden />}
                  {state === 'done' && (
                    <span className="inline-flex items-center gap-1 text-xs text-success">
                      <CircleCheckIcon className="size-3.5" aria-hidden /> {t('builderEditor.publishDlg.dep.done')}
                    </span>
                  )}
                  {state === 'failed' && (
                    <span className="inline-flex items-center gap-1 text-xs text-destructive">
                      <CircleAlertIcon className="size-3.5" aria-hidden /> {t('builderEditor.publishDlg.dep.failed')}
                    </span>
                  )}
                </span>
              </label>
              {item.blocked && <p className="pl-6 text-xs text-muted-foreground">{t(item.blocked === 'review' ? 'builderEditor.publishDlg.dep.review' : 'builderEditor.publishDlg.dep.planned')}</p>}
            </li>
          )
        })}
      </ul>
    </fieldset>
  )
}

/**
 * Publish with an optional note; `error` explains why it cannot (problems, empty page). B11: with
 * `later`, "Publish now | Publish later" — later takes a date and time in the store's timezone and
 * puts the page live then, as it is now (./publishing/publish-when.tsx).
 * B24b: `also` lists what the page needs that has unpublished changes; the ticked ids go to
 * `onPublish` / `later.onSchedule` (published first, now — also when the page is planned for later).
 */
export function PublishDialog({ open, onOpenChange, pending, error, onPublish, popup = false, usedOn = null, check, onShowCheck, later, also }: { open: boolean; onOpenChange: (open: boolean) => void; pending: boolean; error: string | null; onPublish: (note: string | null, options?: { cancelSchedule?: boolean }, also?: string[]) => void; popup?: boolean; /** B9: a global section — how many pages show it. */ usedOn?: number | null; /** B10: the page check (summary above the note). */ check?: PageCheck; /** B10: opens the Check page panel. */ onShowCheck?: () => void; /** B11: offer "Publish later". */ later?: PublishLater; /** B24b: dependencies with unpublished changes and how their publish went. */ also?: { items: PublishDependency[]; status: Record<string, DependencyStatus> } }) {
  const t = useDesignT()
  const [note, setNote] = useState('')
  const when = usePublishWhen(open, later)
  const noun = usedOn !== null ? t('builderEditor.noun.globalSection') : popup ? t('builderEditor.noun.popup') : t('builderEditor.noun.page')
  // B24b: the owner's ticks over the default (ticked now, unticked when scheduling); reset when the dialog opens or the mode changes.
  const [ticks, setTicks] = useState<Record<string, boolean>>({})
  const [ticksFor, setTicksFor] = useState<string | null>(null)
  const tickKey = open ? when.mode : null
  if (tickKey !== ticksFor) {
    setTicksFor(tickKey)
    setTicks({})
  }
  const items = also?.items ?? []
  const status = also?.status ?? {}
  const chosen = new Set(items.filter((item) => item.blocked === null && (ticks[item.id] ?? !when.scheduling)).map((item) => item.id))
  // Already published in an earlier try: not again.
  const toPublish = items.filter((item) => chosen.has(item.id) && status[item.id] !== 'done').map((item) => item.id)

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
              if (iso) later.onSchedule(iso, note.trim() || null, ...(also ? [toPublish] : []))
              return
            }
            onPublish(note.trim() || null, when.nowOptions, ...(also ? [toPublish] : []))
          }}
        >
          {/* B21: the first time, a one-line tip: Check page looks for problems first. */}
          <FirstPublishTip onShowCheck={onShowCheck} />
          {/* B23b: the page check first, then Now / Later, then the note. */}
          {check && <PublishCheck check={check} onShowAll={onShowCheck} />}
          <PublishWhenFields when={when} noun={noun} />
          {items.length > 0 && <AlsoPublish items={items} chosen={chosen} onToggle={(id, on) => setTicks((current) => ({ ...current, [id]: on }))} status={status} scheduling={when.scheduling} noun={noun} />}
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

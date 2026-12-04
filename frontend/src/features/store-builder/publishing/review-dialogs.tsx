import { useId, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlertIcon, ClipboardCheckIcon, Loader2Icon, MessageSquareIcon, TriangleAlertIcon, Undo2Icon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ErrorState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useCurrentUserQuery } from '@/features/auth/api'
import { errorMessage } from '@/i18n/api-errors'
import { translate, useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { builderAdminKeys, useCanvasContextQuery, useDocumentsQuery, useElementsQuery } from '../api'
import { kindInfo } from '../document-kind'
import { approveReview, fetchLiveRender, fetchReview, publishingKeys, REVIEW_COMMENT_MAX, REVIEW_NOTE_MAX, sendBackReview, type DocumentReview, type ReviewDetail } from '../publishing-api'
import type { PageCheck } from '../use-page-check'
import { countsText } from '../page-check'
import { checkScheduleInput, defaultScheduleInput, formatStoreTime, scheduleBounds, storeTimeLabel } from './schedule-time'
import { SideBySide, type ChangesState, type Side } from './side-by-side'
import { canvasSurroundings } from './surroundings'

/*
 * B11 approval. People who may edit but not publish send the draft for approval ("Submit for
 * review"); people who may publish open the review: the live page and the page that was sent, side
 * by side with the list of changes, then Approve & publish (now or at a time) or Send back with a
 * comment. Follows the admin language (BN3c); names, notes and comments are data.
 */

/* ---------------------------------------------------------------- submit ------------------- */

export function SubmitReviewDialog({ open, onOpenChange, pending, error, onSubmit, noun, current, check }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  pending: boolean
  error: string | null
  onSubmit: (note: string | null) => void
  noun: string
  /** The document's latest review (a pending one is replaced; a sent-back one shows its comment). */
  current: DocumentReview | null
  check?: PageCheck
}) {
  const [note, setNote] = useState('')
  const id = useId()
  const t = useT()
  const timeZone = useCurrentUserQuery().data?.organization?.timezone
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
          <DialogTitle>{t('builderPanels.review.submitTitle', { noun })}</DialogTitle>
          <DialogDescription>{t('builderPanels.review.submitText', { noun })}</DialogDescription>
        </DialogHeader>
        <form
          id="review-form"
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            onSubmit(note.trim() || null)
          }}
        >
          {current?.status === 'sent_back' && current.comment && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm" data-testid="sent-back-comment">
              <p className="font-medium">{current.decided_by?.name ? t('builderPanels.review.lastSentBackBy', { name: current.decided_by.name }) : t('builderPanels.review.lastSentBack')}</p>
              <p className="mt-1 whitespace-pre-line">{current.comment}</p>
            </div>
          )}
          {current?.status === 'pending' && <p className="text-sm text-muted-foreground">{t('builderPanels.review.alreadyWaiting', { when: formatStoreTime(current.submitted_at, timeZone), noun })}</p>}
          {check && (
            <p className="flex items-center gap-2 text-sm" role="status">
              {check.counts.errors > 0 ? <CircleAlertIcon className="size-4 text-destructive" aria-hidden /> : <ClipboardCheckIcon className="size-4 text-muted-foreground" aria-hidden />}
              {t('builderPanels.review.pageCheck', { counts: countsText(check.counts) })}
            </p>
          )}
          <Label htmlFor={id}>{t('builderPanels.review.message')}</Label>
          <Textarea id={id} value={note} maxLength={REVIEW_NOTE_MAX} rows={3} placeholder={t('builderPanels.review.messagePlaceholder')} onChange={(e) => setNote(e.target.value)} />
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
          <Button type="submit" form="review-form" disabled={pending}>
            {pending && <Loader2Icon className="animate-spin" aria-hidden />} {t('builderPanels.review.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* ---------------------------------------------------------------- review screen ------------ */

type Decision = { kind: 'approved'; scheduled: string | null } | { kind: 'sent_back' }

/** 409 REVIEW_NOT_PENDING: someone else decided (or it was withdrawn) — the screen shows where it stands. */
const isNotPending = (error: unknown) => error instanceof ApiError && (error.code === 'REVIEW_NOT_PENDING' || error.status === 409)

function DecisionPanel({ review, onDecided, onStale }: { review: ReviewDetail; onDecided: (decision: Decision) => void; onStale: () => void }) {
  const timeZone = useCurrentUserQuery().data?.organization?.timezone
  const t = useT()
  const [when, setWhen] = useState<'now' | 'later'>('now')
  const [at, setAt] = useState(() => defaultScheduleInput(timeZone))
  const [atError, setAtError] = useState<string | null>(null)
  const [sendingBack, setSendingBack] = useState(false)
  const [comment, setComment] = useState('')
  const [commentError, setCommentError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'approve' | 'back' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const ids = useId()
  const bounds = scheduleBounds(timeZone)
  const checked = when === 'later' ? checkScheduleInput(at, timeZone) : null
  // A publish planned for the page already: approving now cancels it unless unticked.
  const documents = useDocumentsQuery()
  const schedule = review.document.schedule ?? documents.data?.find((d) => d.id === review.document.id)?.schedule ?? null
  const planned = schedule?.status === 'pending' ? schedule : null
  const [cancelPlanned, setCancelPlanned] = useState(true)
  const fail = (e: unknown) => {
    if (isNotPending(e)) {
      toast.info(translate('builderPanels.review.stale'))
      onStale()
      return
    }
    setError(e instanceof ApiError && e.code === 'DOCUMENT_INVALID' ? translate('builderPanels.review.invalid', { message: e.message }) : e instanceof Error ? errorMessage(e) : translate('builderPanels.review.failed'))
  }

  const approve = async () => {
    let publishAt: string | null = null
    if (when === 'later') {
      if (!checked || !checked.ok) {
        setAtError(checked && !checked.ok ? checked.error : translate('builderPanels.publish.whenError'))
        return
      }
      publishAt = checked.iso
    }
    setBusy('approve')
    setError(null)
    try {
      await approveReview(review.id, { publish_at: publishAt, note: null, ...(planned && !publishAt ? { cancel_schedule: cancelPlanned } : {}) })
      onDecided({ kind: 'approved', scheduled: publishAt })
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }

  const sendBack = async () => {
    const text = comment.trim()
    if (!text) {
      setCommentError(translate('builderPanels.review.whatChange'))
      return
    }
    setBusy('back')
    setError(null)
    try {
      await sendBackReview(review.id, text)
      onDecided({ kind: 'sent_back' })
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }

  if (review.status !== 'pending') {
    return (
      <p className="p-3 text-sm text-muted-foreground" role="status">
        {t(review.status === 'approved' ? 'builderPanels.review.wasApproved' : review.status === 'withdrawn' ? 'builderPanels.review.wasWithdrawn' : 'builderPanels.review.wasSentBack')}
        {review.decided_by?.name ? t('builderPanels.review.by', { name: review.decided_by.name }) : ''}
        {review.decided_at ? t('builderPanels.review.on', { when: formatStoreTime(review.decided_at, timeZone) }) : ''}.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-3 border-t p-3" data-testid="review-decision">
      {!sendingBack ? (
        <>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1 text-sm font-medium">{t('builderPanels.review.approveLegend')}</legend>
            {(
              [
                { value: 'now', label: t('builderPanels.review.now') },
                { value: 'later', label: t('builderPanels.review.later') },
              ] as const
            ).map((option) => (
              <label key={option.value} className="flex items-center gap-2 text-sm">
                <input type="radio" name={`${ids}-when`} value={option.value} checked={when === option.value} onChange={() => setWhen(option.value)} className="accent-primary" />
                {option.label}
              </label>
            ))}
          </fieldset>
          {when === 'now' && planned && (
            <label className="flex items-start gap-2 rounded-md border border-info/40 bg-info/5 p-2 text-sm">
              <input type="checkbox" checked={cancelPlanned} onChange={(e) => setCancelPlanned(e.target.checked)} className="mt-0.5 accent-primary" />
              <span>{t('builderPanels.review.plannedCancel', { when: formatStoreTime(planned.publish_at, timeZone) })}</span>
            </label>
          )}
          {when === 'later' && (
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${ids}-at`}>{t('builderPanels.publish.dateTime')}</Label>
              <Input
                id={`${ids}-at`}
                type="datetime-local"
                value={at}
                min={bounds.min}
                max={bounds.max}
                aria-invalid={atError ? true : undefined}
                aria-describedby={`${ids}-at-hint${atError ? ` ${ids}-at-error` : ''}`}
                onChange={(e) => {
                  setAt(e.target.value)
                  setAtError(null)
                }}
              />
              <p id={`${ids}-at-hint`} className="text-xs text-muted-foreground">
                {t('builderPanels.publish.inZone', { zone: storeTimeLabel(timeZone) })}
                {checked?.ok && t('builderPanels.review.goesLiveOn', { when: formatStoreTime(checked.iso, timeZone) })}
              </p>
              {atError && (
                <p id={`${ids}-at-error`} role="alert" className="text-sm text-destructive">
                  {atError}
                </p>
              )}
            </div>
          )}
          <Button type="button" disabled={busy !== null} onClick={() => void approve()}>
            {busy === 'approve' ? <Loader2Icon className="animate-spin" aria-hidden /> : <ClipboardCheckIcon aria-hidden />}
            {t(when === 'later' ? 'builderPanels.review.approveSchedule' : 'builderPanels.review.approveNow')}
          </Button>
          <Button type="button" variant="outline" disabled={busy !== null} onClick={() => setSendingBack(true)}>
            <Undo2Icon aria-hidden /> {t('builderPanels.review.sendBackOpen')}
          </Button>
        </>
      ) : (
        <form
          className="flex flex-col gap-1.5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            void sendBack()
          }}
        >
          <Label htmlFor={`${ids}-comment`}>{t('builderPanels.review.shouldChange')}</Label>
          <Textarea
            id={`${ids}-comment`}
            value={comment}
            rows={4}
            autoFocus
            required
            maxLength={REVIEW_COMMENT_MAX}
            placeholder={t('builderPanels.review.commentPlaceholder')}
            aria-invalid={commentError ? true : undefined}
            aria-describedby={commentError ? `${ids}-comment-error` : undefined}
            onChange={(e) => {
              setComment(e.target.value)
              setCommentError(null)
            }}
          />
          {commentError && (
            <p id={`${ids}-comment-error`} role="alert" className="text-sm text-destructive">
              {commentError}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy !== null}>
              {busy === 'back' ? <Loader2Icon className="animate-spin" aria-hidden /> : <MessageSquareIcon aria-hidden />} {t('builderPanels.review.sendBack')}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setSendingBack(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * The review of one request (full screen): the live version and the version that was sent side by
 * side, what changed, and the decision. `onDecided` runs after an approve or send back.
 */
export function ReviewScreen({ reviewId, onClose, onDecided }: { reviewId: string | null; onClose: () => void; onDecided?: (decision: Decision, review: ReviewDetail) => void }) {
  const queryClient = useQueryClient()
  const t = useT()
  const timeZone = useCurrentUserQuery().data?.organization?.timezone
  const review = useQuery({ queryKey: publishingKeys.review(reviewId ?? '-'), queryFn: ({ signal }) => fetchReview(reviewId as string, signal), enabled: reviewId !== null, staleTime: 0 })
  const context = useCanvasContextQuery()
  const elements = useElementsQuery()
  const labels = new Map<string, string>((elements.data?.types ?? []).map((t) => [t.type as string, t.label]))
  const typeLabel = (type: string) => labels.get(type) ?? (type === 'section' ? t('builderPanels.review.section') : type === 'column' ? t('builderPanels.review.column') : type.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()))

  const data = review.data
  const doc = data?.document
  const live = useQuery({ queryKey: publishingKeys.render(doc?.id ?? '-', 'live'), queryFn: ({ signal }) => fetchLiveRender(doc!.id, signal), enabled: doc !== undefined, staleTime: 60_000 })
  const info = doc ? kindInfo({ kind: doc.kind, key: doc.key }) : null
  const right: Side = review.isPending ? { status: 'loading' } : review.error ? { status: 'error', error: review.error, retry: () => void review.refetch() } : { status: 'ready', payload: data!.render }
  const left: Side = review.error
    ? { status: 'error', error: review.error, retry: () => void review.refetch() }
    : review.isPending || live.isPending
      ? { status: 'loading' }
      : live.error
        ? { status: 'error', error: live.error, retry: () => void live.refetch() }
        : live.data
          ? { status: 'ready', payload: live.data }
          : { status: 'empty', text: t('builderPanels.review.notLive', { noun: info?.noun ?? t('builderPanels.review.page') }) }
  const changes: ChangesState = review.isPending ? { status: 'loading' } : review.error ? { status: 'error', error: review.error, retry: () => void review.refetch() } : { status: 'ready', result: data!.changes }

  const decided = (decision: Decision) => {
    if (!data) return
    void queryClient.invalidateQueries({ queryKey: ['store-builder', 'reviews'] })
    void queryClient.invalidateQueries({ queryKey: builderAdminKeys.documents })
    const name = `“${data.document.title}”`
    if (decision.kind === 'sent_back') toast.success(data.submitted_by?.name ? t('builderPanels.review.sentBackToToast', { name, person: data.submitted_by.name }) : t('builderPanels.review.sentBackToast', { name }))
    else if (decision.scheduled) toast.success(t('builderPanels.review.approvedLater', { name, when: formatStoreTime(decision.scheduled, timeZone) }))
    else toast.success(t('builderPanels.review.approvedNow', { name }))
    onDecided?.(decision, data)
    onClose()
  }

  return (
    <Dialog open={reviewId !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false} className="flex h-[100dvh] w-screen max-w-none flex-col gap-0 rounded-none p-0 sm:max-w-none" data-testid="review-screen">
        <DialogHeader className="flex flex-row flex-wrap items-start gap-3 border-b px-4 py-2">
          <div className="mr-auto flex min-w-0 flex-col gap-0.5">
            <DialogTitle className="flex items-center gap-2 text-base">
              <ClipboardCheckIcon className="size-5" aria-hidden /> {t('builderPanels.review.title', { title: doc?.title ?? '…' })}
            </DialogTitle>
            <DialogDescription className="text-sm">
              {data ? t('builderPanels.review.sentByText', { name: data.submitted_by?.name ?? t('builderPanels.review.teamMember'), when: formatStoreTime(data.submitted_at, timeZone) }) : t('builderPanels.review.loadingRequest')}
            </DialogDescription>
          </div>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t('builderPanels.review.close')} onClick={onClose}>
            <XIcon />
          </Button>
        </DialogHeader>
        {data?.draft_changed && data.status === 'pending' && (
          <p role="note" className="flex items-start gap-2 border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm" data-testid="draft-changed">
            <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
            {t('builderPanels.review.draftChanged')}
          </p>
        )}
        {context.error ? (
          <div className="p-6">
            <ErrorState title={t('builderPanels.review.previewError')} error={context.error} onRetry={() => void context.refetch()} />
          </div>
        ) : !context.data ? (
          <p role="status" className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" aria-hidden /> {t('builderPanels.review.loading')}
          </p>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            <SideBySide
              bootstrap={context.data.bootstrap}
              surroundings={doc ? canvasSurroundings(doc) : 'page'}
              emptyText={t('builderPanels.review.nothingOn', { noun: info?.noun ?? t('builderPanels.review.page') })}
              typeLabel={typeLabel}
              left={{ title: t('builderPanels.review.liveNow'), label: t('builderPanels.review.liveNow'), side: left }}
              right={{ title: t('builderPanels.review.sentForApproval'), label: t('builderPanels.review.sentForApproval'), side: right }}
              changes={changes}
            />
            {data && (
              <aside aria-label={t('builderPanels.review.decision')} className="flex w-full shrink-0 flex-col overflow-y-auto border-t bg-background lg:w-72 lg:border-t-0 lg:border-l">
                {data.note && (
                  <div className="border-b p-3 text-sm">
                    <p className="font-medium">{t('builderPanels.review.theirMessage')}</p>
                    <p className="mt-1 whitespace-pre-line break-words">{data.note}</p>
                  </div>
                )}
                <DecisionPanel
                  key={`${data.id}:${data.status}`}
                  review={data}
                  onDecided={decided}
                  onStale={() => {
                    void review.refetch()
                    void queryClient.invalidateQueries({ queryKey: ['store-builder', 'reviews'] })
                    void queryClient.invalidateQueries({ queryKey: builderAdminKeys.documents })
                  }}
                />
              </aside>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

export type { Decision as ReviewDecision }

import { useState } from 'react'
import { CalendarClockIcon, CalendarX2Icon, ClockIcon, Loader2Icon, MessageSquareWarningIcon } from 'lucide-react'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { useCurrentUserQuery } from '@/features/auth/api'
import { useT } from '@/i18n/use-i18n'
import { useDesignT } from '../app-design-context'
import { failureText, type DocumentReview, type DocumentSchedule } from '../publishing-api'
import { formatStoreTime, storeTimeLabel } from './schedule-time'

/*
 * B11 status chips of the editor toolbar: a planned publish ("Goes live 20 Nov, 09:00", cancel)
 * or one that failed, and the approval state ("Waiting for approval", "Sent back"). Each chip is a
 * button opening the details. Their names avoid the word "publish", which the toolbar's Publish
 * button owns.
 */

const chip = 'inline-flex h-7 max-w-56 items-center gap-1.5 truncate rounded-full border px-2.5 text-xs font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&_svg]:size-3.5 [&_svg]:shrink-0'

export function ScheduleChip({ schedule, timeZone, canChange, onCancel, onReschedule, noun = 'page' }: {
  schedule: DocumentSchedule | null
  /** What goes live ("page", "theme"). */
  noun?: string
  timeZone: string | undefined
  /** Cancel / pick a new time (the publish permission). */
  canChange: boolean
  onCancel: () => Promise<void>
  onReschedule: () => void
}) {
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const t = useDesignT()
  if (!schedule || (schedule.status !== 'pending' && schedule.status !== 'failed')) return null
  const failed = schedule.status === 'failed'
  const when = formatStoreTime(schedule.publish_at, timeZone)
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-testid="schedule-chip"
            className={cn(chip, failed ? 'border-destructive/40 bg-destructive/10 text-destructive-soft-foreground' : 'border-info/40 bg-info/10 text-info-soft-foreground')}
            aria-label={failed ? t('builderPanels.chip.failedAria') : t('builderPanels.chip.scheduledAria', { when })}
          >
            {failed ? <CalendarX2Icon aria-hidden /> : <CalendarClockIcon aria-hidden />}
            <span className="truncate">{failed ? t('builderPanels.chip.failed') : t('builderPanels.chip.goesLive', { when: formatStoreTime(schedule.publish_at, timeZone, { short: true }) })}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="flex w-80 flex-col gap-2 text-sm" data-testid="schedule-details">
          {failed ? (
            <>
              <p className="font-medium">{t('builderPanels.chip.failedTitle', { when })}</p>
              <p>{failureText(schedule) ?? t('builderPanels.chip.failedReason')} {t('builderPanels.chip.earlierShown')}</p>
              {canChange && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setOpen(false)
                    onReschedule()
                  }}
                >
                  {t('builderPanels.chip.fix')}
                </Button>
              )}
            </>
          ) : (
            <>
              <p className="font-medium">{t('builderPanels.chip.goesLiveOn', { when })}</p>
              <p className="text-xs text-muted-foreground">
                {schedule.created_by?.name
                  ? t('builderPanels.chip.asPlannedBy', { zone: storeTimeLabel(timeZone), noun, name: schedule.created_by.name })
                  : t('builderPanels.chip.asPlanned', { zone: storeTimeLabel(timeZone), noun })}
              </p>
              {schedule.note && <p className="rounded bg-muted px-2 py-1">{schedule.note}</p>}
              {canChange && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setOpen(false)
                      onReschedule()
                    }}
                  >
                    <ClockIcon aria-hidden /> {t('builderPanels.chip.changeTime')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    onClick={() => {
                      setOpen(false)
                      setConfirm(true)
                    }}
                  >
                    {busy && <Loader2Icon className="animate-spin" aria-hidden />} {t('builderPanels.chip.cancelIt')}
                  </Button>
                </div>
              )}
            </>
          )}
        </PopoverContent>
      </Popover>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('builderPanels.chip.cancelTitle')}
        description={t('builderPanels.chip.cancelBody', { noun, when })}
        confirmLabel={t('builderPanels.chip.cancelIt')}
        pending={busy}
        onConfirm={() => {
          setBusy(true)
          void onCancel().finally(() => {
            setBusy(false)
            setConfirm(false)
          })
        }}
      />
    </>
  )
}

export function ReviewChip({ review, canPublish, onOpenReview, onResubmit, onWithdraw }: {
  review: DocumentReview | null
  canPublish: boolean
  /** Publishers: open the review screen. */
  onOpenReview: () => void
  /** Submitters: send it again after fixing. */
  onResubmit: () => void
  /** Submitters: take a pending request back. */
  onWithdraw: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [withdrawing, setWithdrawing] = useState(false)
  const t = useT()
  const timeZone = useCurrentUserQuery().data?.organization?.timezone
  if (!review || (review.status !== 'pending' && review.status !== 'sent_back')) return null
  const pending = review.status === 'pending'
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid="review-chip"
          className={cn(chip, pending ? 'border-warning/50 bg-warning/15 text-warning-soft-foreground' : 'border-destructive/40 bg-destructive/10 text-destructive-soft-foreground')}
          aria-label={t(pending ? 'builderPanels.chip.waitingAria' : 'builderPanels.chip.sentBackAria')}
        >
          {pending ? <ClockIcon aria-hidden /> : <MessageSquareWarningIcon aria-hidden />}
          <span className="truncate">{pending ? t('builderPanels.chip.waiting') : review.comment ? t('builderPanels.chip.sentBackWith', { comment: review.comment }) : t('builderPanels.chip.sentBack')}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-80 flex-col gap-2 text-sm" data-testid="review-details">
        {pending ? (
          <>
            <p className="font-medium">{t('builderPanels.chip.waiting')}</p>
            <p className="text-xs text-muted-foreground">
              {review.submitted_by?.name
                ? t('builderPanels.chip.sentBy', { when: formatStoreTime(review.submitted_at, timeZone), name: review.submitted_by.name })
                : t('builderPanels.chip.sent', { when: formatStoreTime(review.submitted_at, timeZone) })}
              {review.draft_changed ? ` ${t('builderPanels.chip.draftChanged')}` : ''}
            </p>
            {review.note && <p className="rounded bg-muted px-2 py-1 whitespace-pre-line">{review.note}</p>}
            {canPublish ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setOpen(false)
                  onOpenReview()
                }}
              >
                {t('builderPanels.chip.openReview')}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={withdrawing}
                onClick={() => {
                  setWithdrawing(true)
                  void onWithdraw().finally(() => {
                    setWithdrawing(false)
                    setOpen(false)
                  })
                }}
              >
                {withdrawing && <Loader2Icon className="animate-spin" aria-hidden />} {t('builderPanels.chip.withdraw')}
              </Button>
            )}
          </>
        ) : (
          <>
            <p className="font-medium">{review.decided_by?.name ? t('builderPanels.chip.sentBackBy', { name: review.decided_by.name }) : t('builderPanels.chip.sentBack')}</p>
            <p className="rounded border border-destructive/30 bg-destructive/5 px-2 py-1 whitespace-pre-line">{review.comment || t('builderPanels.chip.noComment')}</p>
            {!canPublish && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setOpen(false)
                  onResubmit()
                }}
              >
                {t('builderPanels.chip.resubmit')}
              </Button>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}

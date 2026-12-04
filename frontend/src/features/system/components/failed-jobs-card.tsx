import { useState } from 'react'
import { RefreshCwIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  useDeleteFailedJobMutation,
  useFailedJobsQuery,
  useRetryAllFailedJobsMutation,
  useRetryFailedJobMutation,
  type FailedJob,
} from '@/features/system/api'
import { formatDateTime, formatRelative } from '@/features/system/format'
import { shortClass } from '@/features/system/labels'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

type Confirm = { kind: 'delete'; job: FailedJob } | { kind: 'retry-all' } | null

/** Background jobs that gave up: retry one, retry all, or delete (the payload itself is never shown). */
export function FailedJobsCard({ now }: { now: number }) {
  const t = useT()
  const [page, setPage] = useState(1)
  const [confirm, setConfirm] = useState<Confirm>(null)
  const jobs = useFailedJobsQuery(page)
  const retry = useRetryFailedJobMutation()
  const remove = useDeleteFailedJobMutation()
  const retryAll = useRetryAllFailedJobsMutation()

  const total = jobs.data?.pagination.total ?? 0

  const retryOne = (job: FailedJob) =>
    retry.mutate(job.uuid, {
      onSuccess: () => toast.success(t('system.jobs.queued', { job: job.job })),
      onError: (error) => toast.error(errorMessage(error)),
    })

  const deleteOne = (job: FailedJob) =>
    remove.mutate(job.uuid, {
      onSuccess: () => toast.success(t('system.jobs.deleted', { job: job.job })),
      onError: (error) => toast.error(errorMessage(error)),
      onSettled: () => setConfirm(null),
    })

  const retryEverything = () =>
    retryAll.mutate(undefined, {
      onSuccess: () => {
        toast.success(t('system.jobs.allQueued'))
        setPage(1)
      },
      onError: (error) => toast.error(errorMessage(error)),
      onSettled: () => setConfirm(null),
    })

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <h2>{t('system.jobs.title')}</h2>
          {total > 0 && <Badge variant="destructive">{total}</Badge>}
        </CardTitle>
        <CardDescription>{t('system.jobs.description')}</CardDescription>
        <CardAction>
          <Button variant="outline" size="sm" disabled={total === 0 || retryAll.isPending} onClick={() => setConfirm({ kind: 'retry-all' })}>
            <RefreshCwIcon data-icon="inline-start" aria-hidden />
            {t('system.jobs.retryAll')}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {jobs.isPending ? (
          <LoadingState rows={2} label={t('system.jobs.loading')} />
        ) : jobs.error ? (
          <ErrorState error={jobs.error} onRetry={() => jobs.refetch()} />
        ) : jobs.data.items.length === 0 ? (
          <EmptyState title={t('system.jobs.empty')} description={t('system.jobs.emptyHint')} />
        ) : (
          <>
            <div className="rounded-md border">
              <Table aria-label={t('system.jobs.title')}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('system.jobs.col.job')}</TableHead>
                    <TableHead className="hidden sm:table-cell">{t('system.jobs.col.queue')}</TableHead>
                    <TableHead className="hidden sm:table-cell">{t('system.jobs.col.failed')}</TableHead>
                    <TableHead className="hidden md:table-cell">{t('system.jobs.col.error')}</TableHead>
                    <TableHead className="text-right">
                      <span className="sr-only">{t('system.jobs.col.actions')}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {jobs.data.items.map((job) => (
                    <TableRow key={job.uuid}>
                      <TableCell className="min-w-40 whitespace-normal">
                        <span className="block font-medium break-all" title={job.job}>
                          {shortClass(job.job)}
                        </span>
                        {job.job.includes('\\') &&<span className="block font-mono text-xs break-all text-muted-foreground">{job.job}</span>}
                        {/* Phones: the other columns are folded into this cell. */}
                        <span className="mt-1 block text-xs text-muted-foreground sm:hidden">
                          {job.queue} · {formatRelative(job.failed_at, now)}
                        </span>
                        <span className="mt-1 block text-xs break-words md:hidden">{job.exception}</span>
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap sm:table-cell">
                        {job.queue}
                        <span className="block text-xs text-muted-foreground">{job.connection}</span>
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap sm:table-cell">
                        <time dateTime={job.failed_at ?? undefined} title={formatDateTime(job.failed_at)}>
                          {formatRelative(job.failed_at, now)}
                        </time>
                      </TableCell>
                      <TableCell className="hidden max-w-96 min-w-48 text-xs break-words whitespace-normal md:table-cell">{job.exception}</TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Button variant="outline" size="sm" disabled={retry.isPending} onClick={() => retryOne(job)} aria-label={t('system.jobs.retryLabel', { job: job.job })}>
                            <RefreshCwIcon data-icon="inline-start" aria-hidden />
                            {t('system.jobs.retry')}
                          </Button>
                          <Button variant="ghost" size="icon-sm" onClick={() => setConfirm({ kind: 'delete', job })} aria-label={t('system.jobs.deleteLabel', { job: job.job })}>
                            <Trash2Icon aria-hidden />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PaginationBar pagination={jobs.data.pagination} onPageChange={setPage} />
          </>
        )}
      </CardContent>

      <ConfirmDialog
        open={confirm?.kind === 'delete'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t('system.jobs.confirm.delete')}
        description={confirm?.kind === 'delete' ? t('system.jobs.confirm.deleteBody', { job: confirm.job.job }) : ''}
        confirmLabel={t('system.jobs.confirm.deleteAction')}
        pending={remove.isPending}
        onConfirm={() => confirm?.kind === 'delete' && deleteOne(confirm.job)}
      />
      <ConfirmDialog
        open={confirm?.kind === 'retry-all'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t('system.jobs.confirm.retryAll')}
        description={t('system.jobs.confirm.retryAllBody', { count: String(total) })}
        confirmLabel={t('system.jobs.retryAll')}
        destructive={false}
        pending={retryAll.isPending}
        onConfirm={retryEverything}
      />
    </Card>
  )
}

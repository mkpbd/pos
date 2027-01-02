import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { DatabaseBackupIcon, Loader2Icon, ShieldCheckIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { systemKeys, useBackupsQuery, useRunBackupMutation, useVerifyBackupMutation, type Backup, type BackupsCheck } from '@/features/system/api'
import { formatBytes, formatCount, formatDateTime, formatRelative } from '@/features/system/format'
import { backupStatusLabel, offsiteLabel, statusLabel, verifyLabel } from '@/features/system/labels'
import { settledRow, WATCH_TIMEOUT_MS, type BackupWatch } from '@/features/system/backup-watch'
import { errorMessage } from '@/i18n/api-errors'
import { translate, useT } from '@/i18n/use-i18n'
import { ApiError, type Paginated } from '@/lib/api/client'
import { rich } from '@/lib/i18n/rich'

function announce(watch: BackupWatch, row: Backup) {
  if (watch.kind === 'backup') {
    if (row.status === 'succeeded') toast.success(translate('system.backups.finished', { file: row.file_name ?? translate('system.backups.fileSaved'), size: formatBytes(row.size_bytes) }))
    else toast.error(row.error ? translate('system.backups.failedWith', { error: row.error }) : translate('system.backups.failed'))
    if (row.files_status === 'failed') toast.warning(translate('system.files.failed', { error: row.files_error ?? '' }))
    return
  }
  if (row.verify_status === 'passed') toast.success(translate(row.verify_mode === 'restore' ? 'system.backups.verifiedRestore' : 'system.backups.verifiedFile'))
  else toast.error(row.verify_error ? translate('system.backups.verifyFailedWith', { error: row.verify_error }) : translate('system.backups.verifyFailed'))
}

function scheduleText(check: BackupsCheck): string {
  const when = check.schedule_time ? translate('system.backups.everyDayAt', { time: check.schedule_time }) : translate('system.backups.everyDay')
  const keep = check.keep_days ? translate('system.backups.keep', { days: String(check.keep_days) }) : ''
  return translate('system.backups.schedule', { when, keep })
}

type Confirm = { kind: 'backup' } | { kind: 'verify'; backup: Backup } | null

export function BackupsCard({ check, now }: { check: BackupsCheck; now: number }) {
  const t = useT()
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [watch, setWatch] = useState<BackupWatch | null>(null)
  const [finished, setFinished] = useState<{ watch: BackupWatch; row: Backup } | null>(null)
  const [confirm, setConfirm] = useState<Confirm>(null)
  const backups = useBackupsQuery(page, watch !== null)
  const runBackup = useRunBackupMutation()
  const verify = useVerifyBackupMutation()

  const items = backups.data?.items ?? []
  const running = items.some((b) => b.status === 'running')

  // The watched run finished: stop waiting (render-phase update, no effect needed) and announce it below.
  const settled = watch && backups.data && !backups.isPlaceholderData ? settledRow(watch, items) : null
  if (watch && settled) {
    setWatch(null)
    setFinished({ watch, row: settled })
  }

  useEffect(() => {
    if (!finished) return
    announce(finished.watch, finished.row)
  }, [finished])

  // Polling stops when nothing is running any more: refresh the status report (last backup, warnings) once.
  const busy = watch !== null || running
  const wasBusy = useRef(busy)
  useEffect(() => {
    if (wasBusy.current && !busy) void queryClient.invalidateQueries({ queryKey: systemKeys.status })
    wasBusy.current = busy
  }, [busy, queryClient])

  useEffect(() => {
    if (!watch) return
    const timer = setTimeout(() => {
      setWatch(null)
      toast.info(translate('system.backups.stillWorking'))
    }, WATCH_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [watch])

  const startBackup = () => {
    // The newest row before this run: the run is over once a different, finished row leads page 1.
    const firstPage = page === 1 ? backups.data : queryClient.getQueryData<Paginated<Backup>>([...systemKeys.backups, 1])
    const previousNewestId = firstPage?.items[0]?.id ?? null
    runBackup.mutate(undefined, {
      onSuccess: (queued) => {
        toast.success(t('system.backups.started'))
        setPage(1)
        setWatch({ kind: 'backup', previousNewestId, backupId: typeof queued?.id === 'string' ? queued.id : null })
      },
      onError: (error) => {
        if (error instanceof ApiError && error.code === 'BACKUP_RUNNING') toast.info(errorMessage(error) || t('system.backups.alreadyRunning'))
        else toast.error(errorMessage(error))
      },
      onSettled: () => setConfirm(null),
    })
  }

  const startVerify = (backup: Backup) => {
    verify.mutate(backup.id, {
      onSuccess: () => {
        toast.success(t('system.backups.verifyStarted'))
        setWatch({ kind: 'verify', backupId: backup.id, previousVerifiedAt: backup.verified_at })
      },
      onError: (error) => toast.error(errorMessage(error)),
      onSettled: () => setConfirm(null),
    })
  }

  const overall = statusLabel(check.status)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <h2>{t('system.backups.title')}</h2>
          <Badge variant={overall.variant}>{check.enabled ? overall.label : t('system.backups.off')}</Badge>
        </CardTitle>
        <CardDescription>
          {check.enabled ? scheduleText(check) : t('system.backups.manualOnly')}{' '}
          {rich(t('system.backups.lastSuccess'), {
            when: check.last_success_at ? <time dateTime={check.last_success_at} title={formatDateTime(check.last_success_at)}>{formatRelative(check.last_success_at, now)}</time> : t('system.never'),
          })}
        </CardDescription>
        <CardAction>
          <Button size="sm" onClick={() => setConfirm({ kind: 'backup' })} disabled={busy || runBackup.isPending}>
            {busy ? <Loader2Icon data-icon="inline-start" className="animate-spin" aria-hidden /> : <DatabaseBackupIcon data-icon="inline-start" aria-hidden />}
            {t('system.backups.run')}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!check.enabled && (
          <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
            {rich(t('system.backups.setup'), {
              enabled: <code className="font-mono">POS_BACKUP_ENABLED=true</code>,
              after: <code className="font-mono">POS_BACKUP_AFTER_COMMAND</code>,
              filesAfter: <code className="font-mono">POS_BACKUP_FILES_AFTER_COMMAND</code>,
            })}
          </p>
        )}
        <p className="text-sm text-muted-foreground">{t('system.backups.stayOnServer')}</p>
        <p role="status" aria-live="polite" className="sr-only">
          {busy ? t('system.backups.running') : ''}
        </p>

        {backups.isPending ? (
          <LoadingState rows={3} label={t('system.backups.loading')} />
        ) : backups.error ? (
          <ErrorState error={backups.error} onRetry={() => backups.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState title={t('system.backups.empty')} description={t('system.backups.emptyHint')} />
        ) : (
          <>
            <div className="rounded-md border">
              <Table aria-label={t('system.backups.table')}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('system.backups.col.started')}</TableHead>
                    <TableHead>{t('system.backups.col.status')}</TableHead>
                    <TableHead className="hidden sm:table-cell">{t('system.backups.col.size')}</TableHead>
                    <TableHead className="hidden md:table-cell">{t('system.backups.col.checksum')}</TableHead>
                    <TableHead className="hidden md:table-cell">{t('system.backups.col.offsite')}</TableHead>
                    <TableHead className="hidden sm:table-cell">{t('system.backups.col.verified')}</TableHead>
                    <TableHead className="text-right">
                      <span className="sr-only">{t('system.backups.col.actions')}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((b) => {
                    const status = backupStatusLabel(b.status)
                    const verified = verifyLabel(b.verify_status, b.verify_mode)
                    return (
                      <TableRow key={b.id}>
                        <TableCell className="whitespace-nowrap">
                          <time dateTime={b.started_at} title={formatDateTime(b.started_at)}>
                            {formatRelative(b.started_at, now)}
                          </time>
                          <span className="block text-xs text-muted-foreground">{b.triggered_by === 'user' ? t('system.backups.byHand') : t('system.backups.scheduled')}</span>
                          {b.status === 'succeeded' && <span className="block text-xs text-muted-foreground sm:hidden">{formatBytes(b.size_bytes)}</span>}
                          {b.file_deleted_at && <span className="block text-xs text-muted-foreground">{t('system.backups.fileRemoved')}</span>}
                        </TableCell>
                        <TableCell>
                          <Badge variant={status.variant}>{status.label}</Badge>
                          {b.status === 'succeeded' && (
                            <Badge variant={verified.variant} className="mt-1 flex w-fit sm:hidden">
                              {verified.label}
                            </Badge>
                          )}
                          {b.files_status === 'failed' && (
                            <span className="mt-1 block max-w-64 min-w-32 text-xs break-words whitespace-normal text-destructive">{t('system.files.failed', { error: b.files_error ?? '' })}</span>
                          )}
                          {b.error && <span className="mt-1 block max-w-64 min-w-32 text-xs break-words whitespace-normal text-destructive">{b.error}</span>}
                        </TableCell>
                        <TableCell className="hidden whitespace-nowrap tabular-nums sm:table-cell">
                          {b.status === 'succeeded' ? formatBytes(b.size_bytes) : '—'}
                          {b.files_status === 'succeeded' && (
                            <span className="block text-xs text-muted-foreground">{t('system.files.copied', { count: formatCount(b.files_count), size: formatBytes(b.files_bytes) })}</span>
                          )}
                        </TableCell>
                        <TableCell className="hidden font-mono text-xs md:table-cell" title={b.sha256 ?? undefined}>
                          {b.sha256 ? b.sha256.slice(0, 12) : '—'}
                        </TableCell>
                        <TableCell className="hidden whitespace-nowrap md:table-cell" title={b.offsite_error ?? undefined}>
                          {offsiteLabel(b.offsite_status)}
                        </TableCell>
                        <TableCell className="hidden sm:table-cell">
                          <Badge variant={verified.variant}>{verified.label}</Badge>
                          {b.verified_at && (
                            <span className="block text-xs text-muted-foreground">
                              <time dateTime={b.verified_at} title={formatDateTime(b.verified_at)}>{formatRelative(b.verified_at, now)}</time>
                            </span>
                          )}
                          {b.verify_error && <span className="mt-1 block max-w-64 min-w-32 text-xs break-words whitespace-normal text-destructive">{b.verify_error}</span>}
                        </TableCell>
                        <TableCell className="text-right">
                          {b.status === 'succeeded' && !b.file_deleted_at && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setConfirm({ kind: 'verify', backup: b })}
                              disabled={busy || verify.isPending}
                              aria-label={t('system.backups.verifyLabel', { name: b.file_name ?? formatDateTime(b.started_at) })}
                            >
                              <ShieldCheckIcon data-icon="inline-start" aria-hidden />
                              <span className="hidden sm:inline">{t('system.backups.verify')}</span>
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
            {backups.data && <PaginationBar pagination={backups.data.pagination} onPageChange={setPage} />}
          </>
        )}
      </CardContent>

      <ConfirmDialog
        open={confirm?.kind === 'backup'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t('system.backups.confirm.backup')}
        description={t('system.backups.confirm.backupBody')}
        confirmLabel={t('system.backups.run')}
        destructive={false}
        pending={runBackup.isPending}
        onConfirm={startBackup}
      />
      <ConfirmDialog
        open={confirm?.kind === 'verify'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t('system.backups.confirm.verify')}
        description={
          confirm?.kind === 'verify'
            ? t('system.backups.confirm.verifyBody', { file: confirm.backup.file_name ?? t('system.backups.theFile') })
            : ''
        }
        confirmLabel={t('system.backups.verify')}
        destructive={false}
        pending={verify.isPending}
        onConfirm={() => confirm?.kind === 'verify' && startVerify(confirm.backup)}
      />
    </Card>
  )
}

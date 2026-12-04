import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { MailIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { SystemStatusReport } from '@/features/system/api'
import { MailTestDialog } from '@/features/system/components/mail-test-dialog'
import { formatBytes, formatCount, formatDateTime, formatRelative, toNumber } from '@/features/system/format'
import { statusLabel, tableLabel } from '@/features/system/labels'
import { rich } from '@/lib/i18n/rich'
import { useT } from '@/i18n/use-i18n'

function StatusBadge({ status }: { status: string }) {
  const { label, variant } = statusLabel(status)
  return <Badge variant={variant}>{label}</Badge>
}

function Moment({ iso, now }: { iso: string | null | undefined; now: number }) {
  const t = useT()
  if (!iso) return <>{t('system.never')}</>
  return (
    <time dateTime={iso} title={formatDateTime(iso)}>
      {formatRelative(iso, now)}
    </time>
  )
}

/** One check: name and badge on the first line, the details below (wraps on a phone). */
function CheckRow({ name, status, children }: { name: string; status: string; children?: ReactNode }) {
  return (
    <li className="flex flex-col gap-1.5 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">{name}</h3>
        <StatusBadge status={status} />
      </div>
      {children && <div className="text-muted-foreground">{children}</div>}
    </li>
  )
}

function StorageBar({ free, total }: { free: number | null; total: number | null }) {
  const t = useT()
  if (free === null || total === null || total <= 0) return <p>{t('system.health.freeUnknown')}</p>
  const usedPercent = Math.min(100, Math.max(0, Math.round(((total - free) / total) * 100)))
  const freePercent = 100 - usedPercent
  const text = t('system.health.free', { free: formatBytes(free), total: formatBytes(total), percent: String(freePercent) })
  return (
    <div className="flex flex-col gap-1.5">
      <div
        role="meter"
        aria-label={t('system.health.diskUsed')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={usedPercent}
        aria-valuetext={text}
        className="h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div className={freePercent < 10 ? 'h-full bg-destructive' : 'h-full bg-primary'} style={{ width: `${usedPercent}%` }} />
      </div>
      <p>{text}</p>
    </div>
  )
}

/** Health of the install for platform admins: dependencies, heartbeats, mail, disk, errors and retention. */
export function HealthCard({ report, now, adminEmail }: { report: SystemStatusReport; now: number; adminEmail: string }) {
  const t = useT()
  const [mailOpen, setMailOpen] = useState(false)
  const { checks, app } = report
  const retention = report.retention ?? checks.retention ?? null
  const deleted = retention ? Object.entries(retention.deleted ?? {}) : []
  const openErrors = toNumber(checks.errors.open) ?? 0

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t('system.health.title')}</h2>
        </CardTitle>
        <CardDescription>
          {app.environment} · PHP {app.php_version} · Laravel {app.laravel_version} · {app.timezone}
          {app.debug && t('system.health.debugOn')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul aria-label={t('system.health.checks')} className="divide-y rounded-md border">
          <CheckRow name={t('system.health.database')} status={checks.database} />
          <CheckRow name={t('system.health.cache')} status={checks.cache} />
          <CheckRow name={t('system.health.scheduler')} status={checks.scheduler.status}>
            {rich(t('system.health.lastHeartbeat'), { when: <Moment iso={checks.scheduler.last_heartbeat_at} now={now} /> })}
          </CheckRow>
          <CheckRow name={t('system.health.queue')} status={checks.queue.status}>
            <p>
              {rich(t('system.health.queueLine', { pending: formatCount(checks.queue.pending_jobs), failed: formatCount(checks.queue.failed_jobs) }), {
                driver: <span className="font-mono">{checks.queue.driver}</span>,
              })}
            </p>
            {checks.queue.status !== 'sync' && (
              <p>
                {rich(t('system.health.lastHeartbeat'), { when: <Moment iso={checks.queue.last_heartbeat_at} now={now} /> })}
              </p>
            )}
          </CheckRow>
          <CheckRow name={t('system.health.mail')} status={checks.mail.status}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 break-words">
                {rich(t('system.health.mailLine', { from: checks.mail.from_address || t('system.health.noAddress') }), {
                  mailer: <span className="font-mono">{checks.mail.mailer}</span>,
                })}
              </p>
              <Button variant="outline" size="sm" onClick={() => setMailOpen(true)}>
                <MailIcon data-icon="inline-start" aria-hidden />
                {t('system.health.sendTest')}
              </Button>
            </div>
          </CheckRow>
          <CheckRow name={t('system.health.disk')} status={checks.storage.status}>
            <p className="mb-1.5 font-mono text-xs break-all">{checks.storage.path}</p>
            <StorageBar free={toNumber(checks.storage.free_bytes)} total={toNumber(checks.storage.total_bytes)} />
          </CheckRow>
          <CheckRow name={t('system.health.errors')} status={openErrors > 0 ? 'warn' : 'ok'}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p>
                {t('system.health.errorsLine', { open: formatCount(checks.errors.open), recent: formatCount(checks.errors.new_last_24h) })}
              </p>
              <Button asChild variant="outline" size="sm">
                <Link to="/system-status/errors">{t('system.health.viewErrors')}</Link>
              </Button>
            </div>
          </CheckRow>
          <li className="flex flex-col gap-1.5 px-4 py-3 text-sm">
            <h3 className="font-medium">{t('system.health.cleanup')}</h3>
            <div className="text-muted-foreground">
              {retention?.last_run_at ? (
                <>
                  <p>
                    {rich(t('system.health.lastRun'), { when: <Moment iso={retention.last_run_at} now={now} /> })}
                  </p>
                  {deleted.length > 0 && (
                    <ul aria-label={t('system.health.removed')} className="mt-1 grid gap-x-6 gap-y-0.5 sm:grid-cols-2">
                      {deleted.map(([table, count]) => (
                        <li key={table} className="flex justify-between gap-2">
                          <span>{tableLabel(table)}</span>
                          <span className="tabular-nums">{formatCount(count)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : (
                <p>{t('system.health.notRun')}</p>
              )}
            </div>
          </li>
        </ul>
      </CardContent>
      <MailTestDialog open={mailOpen} onOpenChange={setMailOpen} defaultTo={adminEmail} />
    </Card>
  )
}

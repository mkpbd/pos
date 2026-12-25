import { CheckCircle2Icon, RotateCwIcon, XCircleIcon } from 'lucide-react'
import { PageTitle } from '@/components/common/page-head'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useCurrentUserQuery } from '@/features/auth/api'
import { useHealthQuery } from '@/features/system/api'
import { OperationsView } from '@/features/system/components/operations-view'
import { enumLabel } from '@/i18n/labels'
import { useI18n, useT } from '@/i18n/use-i18n'

/** /system-status — backend health for everyone; platform admins get the operations view (G1b). */
export function SystemStatusPage() {
  const t = useT()
  const { data: me, isPending } = useCurrentUserQuery()

  // Inside the app the session is already loaded (RequireAuth); never show the wrong view while it loads.
  if (isPending) return <LoadingState rows={2} label={t('system.loading')} />
  if (me?.user.is_platform_admin) return <OperationsView adminEmail={me.user.email} />
  return <BackendHealth />
}

function BackendHealth() {
  const { t, time } = useI18n()
  const { data, error, isPending, isFetching, refetch, dataUpdatedAt } = useHealthQuery()

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight"><PageTitle>{t('system.title')}</PageTitle></h1>
        <p className="text-sm text-muted-foreground">{t('system.backend.description')}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {t('system.backend.title')}
            {data && (
              <Badge variant={data.status === 'ok' ? 'success' : 'destructive'}>
                {data.status === 'ok' ? t('system.backend.operational') : t('system.backend.degraded')}
              </Badge>
            )}
          </CardTitle>
          <CardDescription>
            {dataUpdatedAt ? t('system.backend.lastChecked', { time: time(dataUpdatedAt) }) : t('system.backend.checking')}
          </CardDescription>
          <CardAction>
            <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
              <RotateCwIcon data-icon="inline-start" className={isFetching ? 'animate-spin' : undefined} />
              {t('system.refresh')}
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          {isPending ? (
            <LoadingState rows={2} label={t('system.backend.loading')} />
          ) : error ? (
            <ErrorState title={t('system.backend.unreachable')} error={error} onRetry={() => refetch()} />
          ) : (
            <ul className="divide-y rounded-md border">
              {Object.entries(data.checks).map(([name, status]) => (
                <li key={name} className="flex items-center justify-between px-4 py-3 text-sm">
                  <span>{enumLabel(t, 'system.backend.check', name)}</span>
                  {status === 'ok' ? (
                    <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2Icon className="size-4" aria-hidden /> {t('system.status.ok')}
                    </span>
                  ) : (
                    <span className="flex items-center gap-1.5 text-destructive">
                      <XCircleIcon className="size-4" aria-hidden /> {t('system.status.fail')}
                    </span>
                  )}
                </li>
              ))}
              <li className="flex items-center justify-between px-4 py-3 text-sm text-muted-foreground">
                <span>{t('system.backend.environment')}</span>
                <span className="font-mono">{data.environment}</span>
              </li>
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

import { useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useCustomerQuery, useSetOnlineAccountStatusMutation, type OnlineAccountStatus } from '@/features/customers/api'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, type I18n } from '@/i18n/use-i18n'

/** Dates are shown in the organization's timezone, not the browser's. */
function formatInZone(dateTime: I18n['dateTime'], iso: string, timeZone: string | undefined, withTime: boolean): string {
  return dateTime(iso, { timeZone, dateStyle: 'medium', ...(withTime ? { timeStyle: 'short' } : {}) })
}

/** The customer's online store sign-in: read for customers.view, disable/enable for customers.manage. */
export function OnlineAccountCard({ customerId }: { customerId: string }) {
  const me = useAuth()
  const can = useCan()
  const { t, dateTime } = useI18n()
  const canManage = can('customers.manage')
  const timeZone = me.organization?.timezone
  const { data, error, isPending, refetch } = useCustomerQuery(customerId)
  const setStatus = useSetOnlineAccountStatusMutation()
  const [confirmingDisable, setConfirmingDisable] = useState(false)

  const change = (status: OnlineAccountStatus) =>
    setStatus.mutate(
      { customerId, status },
      {
        onSuccess: (a) => toast.success(a.status === 'disabled' ? t('customers.online.disabled') : t('customers.online.enabled')),
        onError: (e) => toast.error(errorMessage(e)),
        onSettled: () => setConfirmingDisable(false),
      },
    )

  const account = data?.online_account ?? null
  const active = account?.status === 'active'

  return (
    <Card size="sm" aria-labelledby="online-account-title" role="region">
      <CardHeader>
        <CardTitle id="online-account-title">{t('customers.online.title')}</CardTitle>
        {canManage && account && (
          <CardAction>
            <Button
              size="sm"
              variant={active ? 'outline' : 'default'}
              disabled={setStatus.isPending}
              onClick={() => (active ? setConfirmingDisable(true) : change('active'))}
            >
              {setStatus.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {active ? t('customers.online.disable') : t('customers.online.enable')}
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        {isPending ? (
          <LoadingState rows={2} label={t('customers.online.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : !account ? (
          <p className="text-sm text-muted-foreground">{t('customers.online.none')}</p>
        ) : (
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">{t('customers.online.email')}</dt>
              <dd className="break-all">{account.email}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t('customers.online.status')}</dt>
              <dd><Badge variant={active ? 'success' : 'destructive'}>{active ? t('customers.online.active') : t('customers.online.statusDisabled')}</Badge></dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t('customers.online.verified')}</dt>
              <dd>{account.email_verified_at ? formatInZone(dateTime, account.email_verified_at, timeZone, false) : t('customers.online.notVerified')}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t('customers.online.lastSignIn')}</dt>
              <dd>{account.last_login_at ? formatInZone(dateTime, account.last_login_at, timeZone, true) : t('customers.online.never')}</dd>
            </div>
          </dl>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirmingDisable}
        onOpenChange={setConfirmingDisable}
        title={t('customers.online.disableTitle')}
        description={t('customers.online.disableDescription')}
        confirmLabel={t('customers.online.disable')}
        pending={setStatus.isPending}
        onConfirm={() => change('disabled')}
      />
    </Card>
  )
}

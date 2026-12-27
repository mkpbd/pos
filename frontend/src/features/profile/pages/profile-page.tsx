import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon, MonitorSmartphoneIcon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { InDesignOrder, PageItem, PageLayout, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { failureReasonLabel } from '@/features/audit/failure-reasons'
import { changePasswordSchema, type ChangePasswordValues } from '@/features/auth/schemas'
import { useAuth } from '@/features/auth/use-auth'
import { TillPinCard } from '@/features/profile/components/till-pin-card'
import { TwoFactorCard } from '@/features/profile/components/two-factor-card'
import { useChangePasswordMutation, useDeviceTokensQuery, useMyLoginActivityQuery, useRevokeTokenMutation } from '@/features/profile/api'
import { handleFormError } from '@/lib/forms'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { useLocaleMutation } from '@/features/profile/api'
import { LOCALES, type Locale } from '@/lib/i18n/locales'

function ChangePasswordCard() {
  const { t } = useI18n()
  const change = useChangePasswordMutation()
  const form = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { current_password: '', password: '', password_confirmation: '' },
  })
  const { errors } = form.formState

  const onSubmit = form.handleSubmit((values) =>
    change.mutate(values, {
      onSuccess: () => {
        toast.success(t('profile.password.changed'))
        form.reset()
      },
      onError: (error) => handleFormError(error, form.setError, ['current_password', 'password', 'password_confirmation']),
    }),
  )

  return (
    <Card>
      <CardHead title={t('profile.password.title')} description={t('profile.password.description')} />
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <InDesignOrder>
            <FormField name="current_password" label={t('profile.password.current')} error={errors.current_password?.message}>
              <Input type="password" autoComplete="current-password" {...form.register('current_password')} />
            </FormField>
            <FormField name="password" label={t('auth.field.newPassword')} error={errors.password?.message}>
              <Input type="password" autoComplete="new-password" {...form.register('password')} />
            </FormField>
            <FormField name="password_confirmation" label={t('auth.field.confirmNewPassword')} error={errors.password_confirmation?.message}>
              <Input type="password" autoComplete="new-password" {...form.register('password_confirmation')} />
            </FormField>
          </InDesignOrder>
          <PageItem id="submit">
            {(words) => (
              <Button type="submit" className="self-start" disabled={change.isPending}>
                {change.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {words(t('profile.password.submit'))}
              </Button>
            )}
          </PageItem>
        </form>
      </CardContent>
    </Card>
  )
}

function DevicesCard() {
  const { t, dateTime, date } = useI18n()
  const { data, error, isPending, refetch } = useDeviceTokensQuery()
  const revoke = useRevokeTokenMutation()

  return (
    <Card>
      <CardHead title={t('profile.devices.title')} description={t('profile.devices.description')} />
      <CardContent>
        {isPending ? (
          <LoadingState rows={2} label={t('profile.devices.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.length === 0 ? (
          <EmptyState title={t('profile.devices.empty')} description={t('profile.devices.emptyHint')} />
        ) : (
          <ul className="flex flex-col divide-y">
            {data.map((token) => (
              <li key={token.id} className="flex items-center justify-between gap-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <MonitorSmartphoneIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{token.name} {token.is_current && <Badge variant="secondary">{t('profile.devices.thisDevice')}</Badge>}</p>
                    <p className="text-xs text-muted-foreground">
                      {t('profile.devices.lastUsed', { when: token.last_used_at ? dateTime(token.last_used_at) : t('profile.devices.never') })}
                      {token.expires_at && ` · ${t('profile.devices.expires', { date: date(token.expires_at) })}`}
                    </p>
                  </div>
                </div>
                <PageItem id="revoke">
                  {(words) => (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={revoke.isPending}
                      onClick={() => revoke.mutate(token.id, { onSuccess: () => toast.success(t('profile.devices.revoked', { name: token.name })), onError: (e) => toast.error(errorMessage(e)) })}
                    >
                      {words(t('profile.devices.revoke'))}
                    </Button>
                  )}
                </PageItem>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function LoginActivityCard() {
  const { t, dateTime } = useI18n()
  const [page, setPage] = useState(1)
  const { data, error, isPending, refetch } = useMyLoginActivityQuery(page)

  return (
    <Card className="lg:col-span-2">
      <CardHead title={t('profile.activity.title')} description={t('profile.activity.description')} />
      <CardContent className="flex flex-col gap-3">
        {isPending ? (
          <LoadingState rows={3} label={t('profile.activity.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={t('profile.activity.empty')} />
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="when">{t('profile.activity.when')}</TableHead>
                    <TableHead column="result">{t('profile.activity.result')}</TableHead>
                    <TableHead column="via">{t('profile.activity.via')}</TableHead>
                    <TableHead column="ip" className="hidden md:table-cell">{t('profile.activity.ip')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell column="when" className="whitespace-nowrap text-sm">{dateTime(a.created_at)}</TableCell>
                      <TableCell column="result">
                        {a.succeeded ? <Badge variant="success">{t('profile.activity.success')}</Badge> : <Badge variant="destructive">{failureReasonLabel(a.failure_reason)}</Badge>}
                      </TableCell>
                      <TableCell column="via" className="text-sm">{a.channel === 'session' ? t('profile.activity.web') : t('profile.activity.device')}</TableCell>
                      <TableCell column="ip" className="hidden font-mono text-xs md:table-cell">{a.ip_address ?? '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PaginationBar pagination={data.pagination} onPageChange={setPage} />
          </>
        )}
      </CardContent>
    </Card>
  )
}

/** BN1: Profile → Language, saved on the user (PATCH /profile/locale); the screen switches in place. */
function LanguageCard() {
  const { t, locale } = useI18n()
  const save = useLocaleMutation()

  const choose = (value: string) => {
    const next = value as Locale
    if (next === locale) return
    save.mutate(next, {
      onSuccess: () => toast.success(t('profile.language.saved')),
      onError: (error) => toast.error(`${t('shell.language.saveFailed')} ${errorMessage(error)}`),
    })
  }

  return (
    <Card>
      <CardHead title={t('profile.language.title')} description={t('profile.language.description')} />
      <CardContent>
        <fieldset className="flex flex-wrap gap-6" disabled={save.isPending}>
          <legend className="sr-only">{t('profile.language.title')}</legend>
          {LOCALES.map((option) => (
            <label key={option} className="flex items-center gap-2 text-sm">
              <input type="radio" name="profile-locale" value={option} checked={locale === option} onChange={(e) => choose(e.target.value)} className="size-4 accent-primary" />
              {t(`shell.language.${option}`)}
            </label>
          ))}
        </fieldset>
      </CardContent>
    </Card>
  )
}

export function ProfilePage() {
  const me = useAuth()
  const { t } = useI18n()

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('profile.title')} description={`${me.user.name} · ${me.user.email}`} />
      <PageLayout className="grid gap-6 lg:grid-cols-2">
        <PagePart id="language"><LanguageCard /></PagePart>
        <PagePart id="password"><ChangePasswordCard /></PagePart>
        <PagePart id="two_factor"><TwoFactorCard /></PagePart>
        <PagePart id="till_pin"><TillPinCard /></PagePart>
        <PagePart id="devices"><DevicesCard /></PagePart>
        <PagePart id="activity"><LoginActivityCard /></PagePart>
      </PageLayout>
    </div>
  )
}

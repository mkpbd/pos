import { useState } from 'react'
import { Link } from 'react-router'
import { Loader2Icon, RefreshCwIcon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  sourceLabel,
  sourceLink,
  useAccountingSettingsQuery,
  usePostingStatusQuery,
  useRepostMutation,
  useSaveAccountingSettingsMutation,
  type AccountingSettings,
} from '@/features/accounting/api'
import { AccountingHeader } from '@/features/accounting/pages/accounts-page'
import { useCan } from '@/features/auth/use-auth'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, useT } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'
import { ApiError } from '@/lib/api/client'
import { fieldErrorMap } from '@/lib/forms'

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const

/** Mounted once the settings have loaded, so the form starts from them. */
function SettingsForm({ settings }: { settings: AccountingSettings }) {
  const save = useSaveAccountingSettingsMutation()
  const t = useT()
  const [month, setMonth] = useState(String(settings.fiscal_year_start_month))
  const [enabled, setEnabled] = useState(settings.posting_enabled)
  const [postedFrom, setPostedFrom] = useState(settings.posted_from ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})

  return (
    <Card>
      <CardHead title={t('accounting.settings.books')} description={t('accounting.settings.booksHint')} />
      <CardContent>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate({ fiscal_year_start_month: Number(month), posting_enabled: enabled, posted_from: postedFrom || null }, {
              onSuccess: () => { setErrors({}); toast.success(t('accounting.settings.saved')) },
              onError: (err) => setErrors(fieldErrorMap(err)),
            })
          }}
        >
          <PageFields className="grid gap-4 sm:grid-cols-2">
            <FormField name="fiscal_year_start_month" label={t('accounting.settings.yearStart')} error={errors.fiscal_year_start_month} hint={settings.current_fiscal_year_start ? t('accounting.settings.yearBegan', { date: settings.current_fiscal_year_start }) : undefined}>
              {(label) => (
                <Select value={month} onValueChange={setMonth}>
                  <SelectTrigger className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
                  <SelectContent>{MONTHS.map((m) => <SelectItem key={m} value={String(m)}>{t(`accounting.month.${m}`)}</SelectItem>)}</SelectContent>
                </Select>
              )}
            </FormField>
            <FormField name="posted_from" label={t('accounting.settings.postedFrom')} error={errors.posted_from} hint={t('accounting.settings.postedFromHint')}>
              <Input type="date" value={postedFrom} onChange={(e) => setPostedFrom(e.target.value)} />
            </FormField>
          </PageFields>
          <PageItem id="posting_enabled">
            {(words) => (
              <div className="flex items-center gap-2">
                <Switch id="posting-enabled" checked={enabled} onCheckedChange={setEnabled} />
                <Label htmlFor="posting-enabled" className="font-normal">{words(t('accounting.settings.auto'))}</Label>
              </div>
            )}
          </PageItem>
          {(errors.posting_enabled ?? errors.form) && <p role="alert" className="text-sm text-destructive">{errors.posting_enabled ?? errors.form}</p>}
          <PageItem id="save">
            {(words) => (
              <Button type="submit" className="self-start" disabled={save.isPending}>
                {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {words(t('accounting.settings.save'))}
              </Button>
            )}
          </PageItem>
        </form>
      </CardContent>
    </Card>
  )
}

const todayIso = () => new Date().toLocaleDateString('en-CA')

/** ACC2 period lock: its own save, so moving the lock is a deliberate, separately audited change. */
function PeriodLockCard({ settings }: { settings: AccountingSettings }) {
  const save = useSaveAccountingSettingsMutation()
  const t = useT()
  const [through, setThrough] = useState(settings.locked_through ?? '')
  const [error, setError] = useState<string | null>(null)
  const lock = (value: string | null) =>
    save.mutate({ locked_through: value }, {
      onSuccess: (s) => { setError(null); setThrough(s.locked_through ?? ''); toast.success(s.locked_through ? t('accounting.lock.locked', { date: s.locked_through }) : t('accounting.lock.unlocked')) },
      onError: (err) => { const e = fieldErrorMap(err); setError(e.locked_through ?? e.form ?? Object.values(e)[0] ?? null) },
    })

  return (
    <Card>
      <CardHeader>
        <PageItem id="heading">{(words) => <CardTitle>{words(t('accounting.lock.title'))}</CardTitle>}</PageItem>
        <PageItem id="intro">
          <CardDescription>
            {settings.locked_through ? rich(t('accounting.lock.lockedThrough'), { date: <span className="font-medium" data-testid="locked-through">{settings.locked_through}</span> }) : t('accounting.lock.open')}
          </CardDescription>
        </PageItem>
      </CardHeader>
      <CardContent>
        <form noValidate className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (through) lock(through) }}>
          <FormField name="locked_through" label={t('accounting.lock.label')} error={error ?? undefined} hint={t('accounting.lock.hint')}>
            <Input type="date" className="w-44" max={todayIso()} value={through} onChange={(e) => setThrough(e.target.value)} />
          </FormField>
          <PageItems className="flex gap-2">
            <PageItem id="lock">{(words) => <Button type="submit" disabled={save.isPending || !through || through === settings.locked_through}>{words(t('accounting.lock.lock'))}</Button>}</PageItem>
            <PageItem id="clear">{(words) => <Button type="button" variant="outline" disabled={save.isPending || !settings.locked_through} onClick={() => lock(null)}>{words(t('accounting.lock.clear'))}</Button>}</PageItem>
          </PageItems>
        </form>
      </CardContent>
    </Card>
  )
}

function PostingStatusCard() {
  const can = useCan()
  const { t, dateTime } = useI18n()
  const status = usePostingStatusQuery()
  const repost = useRepostMutation()
  const [from, setFrom] = useState('')

  const unposted = Object.entries(status.data?.unposted_counts ?? {}).filter(([, n]) => n > 0)

  return (
    <Card>
      <CardHead title={t('accounting.posting.title')} description={t('accounting.posting.description')} />
      <CardContent className="flex flex-col gap-4">
        {status.isPending ? (
          <LoadingState rows={3} label={t('accounting.posting.loading')} />
        ) : status.error ? (
          <ErrorState error={status.error} onRetry={() => status.refetch()} />
        ) : (
          <>
            <PageItem id="unposted">
              <div className="flex flex-wrap gap-2 text-sm" aria-label={t('accounting.posting.unposted')} data-testid="unposted-counts">
                {unposted.length === 0 ? (
                  <Badge variant="success">{t('accounting.posting.allPosted')}</Badge>
                ) : (
                  unposted.map(([type, n]) => <Badge key={type} variant="warning">{t('accounting.posting.count', { source: sourceLabel(type), count: n })}</Badge>)
                )}
              </div>
            </PageItem>
            {status.data.failures.length > 0 && (
              <div className="overflow-x-auto rounded-md border">
                <Table aria-label={t('accounting.posting.failures')}>
                  <TableHeader>
                    <TableRow>
                      <TableHead column="document">{t('accounting.posting.document')}</TableHead>
                      <TableHead column="error">{t('accounting.posting.error')}</TableHead>
                      <TableHead column="attempts" className="text-right">{t('accounting.posting.attempts')}</TableHead>
                      <TableHead column="last_attempt" className="hidden sm:table-cell">{t('accounting.posting.lastAttempt')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {status.data.failures.map((f) => {
                      const link = sourceLink(f.source_type, f.source_id)
                      return (
                        <TableRow key={`${f.source_type}-${f.source_id}`}>
                          <TableCell column="document" className="text-sm">{link && can(link.permission) ? <Link to={link.to} className="underline underline-offset-4">{sourceLabel(f.source_type)}</Link> : sourceLabel(f.source_type)}</TableCell>
                          <TableCell column="error" className="text-sm text-destructive">{f.error}</TableCell>
                          <TableCell column="attempts" className="text-right font-mono">{f.attempts}</TableCell>
                          <TableCell column="last_attempt" className="hidden text-sm sm:table-cell">{f.last_attempt_at ? dateTime(f.last_attempt_at) : '—'}</TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </>
        )}
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            repost.mutate(from ? { from } : {}, {
              onSuccess: () => toast.success(t('accounting.posting.queued')),
              onError: (err) => toast.error(err instanceof ApiError ? errorMessage(err) : t('accounting.posting.failed')),
            })
          }}
        >
          <PageItem id="from">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="repost-from">{words(t('accounting.posting.from'))}</Label>
                <Input id="repost-from" type="date" className="w-44" value={from} onChange={(e) => setFrom(e.target.value)} />
              </div>
            )}
          </PageItem>
          <PageItem id="repost">
            {(words) => (
              <Button type="submit" variant="outline" disabled={repost.isPending}>
                {repost.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <RefreshCwIcon data-icon="inline-start" />}
                {words(t('accounting.posting.repost'))}
              </Button>
            )}
          </PageItem>
        </form>
      </CardContent>
    </Card>
  )
}

/** /accounting/settings — financial year, automatic posting and its status (accounting.manage). */
export function AccountingSettingsPage() {
  const settings = useAccountingSettingsQuery()
  const t = useT()
  return (
    <div className="flex flex-col gap-6">
      <AccountingHeader description={t('accounting.settings.description')} />
      <PageLayout className="flex max-w-3xl flex-col gap-6">
        {/* It also says that the settings load, or that they could not. */}
        <PagePart id="books">
          {settings.isPending ? (
            <LoadingState rows={3} label={t('accounting.settings.loading')} />
          ) : settings.error ? (
            <ErrorState error={settings.error} onRetry={() => settings.refetch()} />
          ) : (
            <SettingsForm settings={settings.data} />
          )}
        </PagePart>
        <PagePart id="lock">{settings.isSuccess && <PeriodLockCard settings={settings.data} />}</PagePart>
        <PagePart id="posting"><PostingStatusCard /></PagePart>
      </PageLayout>
    </div>
  )
}

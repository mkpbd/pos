import { useState } from 'react'
import { Link } from 'react-router'
import { Loader2Icon, RefreshCwIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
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
import { ApiError } from '@/lib/api/client'
import { fieldErrorMap } from '@/lib/forms'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** Mounted once the settings have loaded, so the form starts from them. */
function SettingsForm({ settings }: { settings: AccountingSettings }) {
  const save = useSaveAccountingSettingsMutation()
  const [month, setMonth] = useState(String(settings.fiscal_year_start_month))
  const [enabled, setEnabled] = useState(settings.posting_enabled)
  const [postedFrom, setPostedFrom] = useState(settings.posted_from ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})

  return (
    <Card>
      <CardHeader>
        <CardTitle>Books</CardTitle>
        <CardDescription>Journals post automatically after each sale, return, receipt, payment, expense and stock change — never holding up the till.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate({ fiscal_year_start_month: Number(month), posting_enabled: enabled, posted_from: postedFrom || null }, {
              onSuccess: () => { setErrors({}); toast.success('Accounting settings saved.') },
              onError: (err) => setErrors(fieldErrorMap(err)),
            })
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Financial year starts in" error={errors.fiscal_year_start_month} hint={settings.current_fiscal_year_start ? `The current year began on ${settings.current_fiscal_year_start}.` : undefined}>
              <Select value={month} onValueChange={setMonth}>
                <SelectTrigger className="w-full" aria-label="Financial year starts in"><SelectValue /></SelectTrigger>
                <SelectContent>{MONTHS.map((m, i) => <SelectItem key={m} value={String(i + 1)}>{m}</SelectItem>)}</SelectContent>
              </Select>
            </FormField>
            <FormField label="Post documents dated from" error={errors.posted_from} hint="Earlier documents are not posted unless you re-post from an earlier date.">
              <Input type="date" value={postedFrom} onChange={(e) => setPostedFrom(e.target.value)} />
            </FormField>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="posting-enabled" checked={enabled} onCheckedChange={setEnabled} />
            <Label htmlFor="posting-enabled" className="font-normal">Post journals automatically</Label>
          </div>
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
          <Button type="submit" className="self-start" disabled={save.isPending}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            Save settings
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

const todayIso = () => new Date().toLocaleDateString('en-CA')

/** ACC2 period lock: its own save, so moving the lock is a deliberate, separately audited change. */
function PeriodLockCard({ settings }: { settings: AccountingSettings }) {
  const save = useSaveAccountingSettingsMutation()
  const [through, setThrough] = useState(settings.locked_through ?? '')
  const [error, setError] = useState<string | null>(null)
  const lock = (value: string | null) =>
    save.mutate({ locked_through: value }, {
      onSuccess: (s) => { setError(null); setThrough(s.locked_through ?? ''); toast.success(s.locked_through ? `Books locked through ${s.locked_through}.` : 'The books are unlocked.') },
      onError: (err) => { const e = fieldErrorMap(err); setError(e.locked_through ?? e.form ?? Object.values(e)[0] ?? null) },
    })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Period lock</CardTitle>
        <CardDescription>
          {settings.locked_through ? <>Books locked through <span className="font-medium" data-testid="locked-through">{settings.locked_through}</span>.</> : 'The books are open: no period is locked.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form noValidate className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (through) lock(through) }}>
          <FormField label="Books locked through" error={error ?? undefined} hint="Manual journals can't be dated on or before this day; documents dated earlier post on the next open day.">
            <Input type="date" className="w-44" max={todayIso()} value={through} onChange={(e) => setThrough(e.target.value)} />
          </FormField>
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending || !through || through === settings.locked_through}>Lock</Button>
            <Button type="button" variant="outline" disabled={save.isPending || !settings.locked_through} onClick={() => lock(null)}>Clear</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

function PostingStatusCard() {
  const can = useCan()
  const status = usePostingStatusQuery()
  const repost = useRepostMutation()
  const [from, setFrom] = useState('')

  const unposted = Object.entries(status.data?.unposted_counts ?? {}).filter(([, n]) => n > 0)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Posting status</CardTitle>
        <CardDescription>Documents still without a journal, and postings that failed. Re-post runs the same scan as the hourly safety net.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {status.isPending ? (
          <LoadingState rows={3} label="Loading posting status" />
        ) : status.error ? (
          <ErrorState error={status.error} onRetry={() => status.refetch()} />
        ) : (
          <>
            <div className="flex flex-wrap gap-2 text-sm" aria-label="Unposted documents" data-testid="unposted-counts">
              {unposted.length === 0 ? (
                <Badge variant="success">Every document is posted</Badge>
              ) : (
                unposted.map(([type, n]) => <Badge key={type} variant="warning">{sourceLabel(type)}: {n} unposted</Badge>)
              )}
            </div>
            {status.data.failures.length > 0 && (
              <div className="overflow-x-auto rounded-md border">
                <Table aria-label="Posting failures">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Document</TableHead>
                      <TableHead>Error</TableHead>
                      <TableHead className="text-right">Attempts</TableHead>
                      <TableHead className="hidden sm:table-cell">Last attempt</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {status.data.failures.map((f) => {
                      const link = sourceLink(f.source_type, f.source_id)
                      return (
                        <TableRow key={`${f.source_type}-${f.source_id}`}>
                          <TableCell className="text-sm">{link && can(link.permission) ? <Link to={link.to} className="underline underline-offset-4">{sourceLabel(f.source_type)}</Link> : sourceLabel(f.source_type)}</TableCell>
                          <TableCell className="text-sm text-destructive">{f.error}</TableCell>
                          <TableCell className="text-right font-mono">{f.attempts}</TableCell>
                          <TableCell className="hidden text-sm sm:table-cell">{f.last_attempt_at ? new Date(f.last_attempt_at).toLocaleString() : '—'}</TableCell>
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
              onSuccess: () => toast.success('Re-posting queued. Journals appear as each document is posted.'),
              onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not start re-posting.'),
            })
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="repost-from">Re-post from (optional)</Label>
            <Input id="repost-from" type="date" className="w-44" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <Button type="submit" variant="outline" disabled={repost.isPending}>
            {repost.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <RefreshCwIcon data-icon="inline-start" />}
            Re-post
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

/** /accounting/settings — financial year, automatic posting and its status (accounting.manage). */
export function AccountingSettingsPage() {
  const settings = useAccountingSettingsQuery()
  return (
    <div className="flex flex-col gap-6">
      <AccountingHeader description="Financial year, automatic posting, the period lock and documents still waiting to be posted." />
      <div className="flex max-w-3xl flex-col gap-6">
        {settings.isPending ? (
          <LoadingState rows={3} label="Loading accounting settings" />
        ) : settings.error ? (
          <ErrorState error={settings.error} onRetry={() => settings.refetch()} />
        ) : (
          <>
            <SettingsForm settings={settings.data} />
            <PeriodLockCard settings={settings.data} />
          </>
        )}
        <PostingStatusCard />
      </div>
    </div>
  )
}

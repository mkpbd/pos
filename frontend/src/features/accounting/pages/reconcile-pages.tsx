import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeftIcon, CheckIcon, Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  latestFinished,
  reconcileErrorText,
  reconcileFigures,
  useAccountsQuery,
  useReconciliationActionMutation,
  useReconciliationQuery,
  useReconciliationsQuery,
  useSaveReconciliationLinesMutation,
  useStartReconciliationMutation,
  useUpdateReconciliationMutation,
  type ReconciliationDetail,
} from '@/features/accounting/api'
import { AccountingHeader } from '@/features/accounting/pages/accounts-page'
import { SourceCell } from '@/features/accounting/pages/journal-pages'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { ApiError } from '@/lib/api/client'
import { fieldErrorMap } from '@/lib/forms'
import { formatMoney, isZeroDecimal } from '@/lib/money'

const todayIso = () => new Date().toLocaleDateString('en-CA')
const SIGNED_MONEY = /^-?\d+(\.\d{1,2})?$/
const errorText = reconcileErrorText

/** A 403 here means the user is limited to some branches: reconciliation covers them all. */
function ReconcileError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return error instanceof ApiError && error.status === 403
    ? <ErrorState title="Needs access to all branches" error={new Error(reconcileErrorText(error))} />
    : <ErrorState error={error} onRetry={onRetry} />
}

/** Mounted with the money accounts loaded: opens a draft and goes to it. */
function StartForm({ accounts }: { accounts: { id: string; code: string; name: string }[] }) {
  const navigate = useNavigate()
  const start = useStartReconciliationMutation()
  const [accountId, setAccountId] = useState('')
  const [date, setDate] = useState(todayIso)
  const [balance, setBalance] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const valid = accountId !== '' && date !== '' && SIGNED_MONEY.test(balance.trim())

  return (
    <Card>
      <CardHeader>
        <CardTitle>Start reconciliation</CardTitle>
        <CardDescription>Enter the closing balance and date of the bank statement, then tick the lines that appear on it.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          className="grid gap-4 sm:grid-cols-[1fr_auto_auto_auto] sm:items-start"
          onSubmit={(e) => {
            e.preventDefault()
            if (!valid) return
            start.mutate({ account_id: accountId, statement_date: date, statement_balance: balance.trim() }, {
              onSuccess: (r) => void navigate(`/accounting/reconciliations/${r.id}`),
              onError: (err) => setErrors(err instanceof ApiError && err.code !== 'VALIDATION_FAILED' ? { form: reconcileErrorText(err) } : fieldErrorMap(err)),
            })
          }}
        >
          <FormField label="Account" error={errors.account_id}>
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger className="w-full" aria-label="Account to reconcile"><SelectValue placeholder="Choose a money account" /></SelectTrigger>
              <SelectContent>{accounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.code} {a.name}</SelectItem>)}</SelectContent>
            </Select>
          </FormField>
          <FormField label="Statement date" error={errors.statement_date}>
            <Input type="date" className="w-40" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
          </FormField>
          <FormField label="Statement balance" error={errors.statement_balance}>
            <Input inputMode="decimal" className="w-40 text-right font-mono" value={balance} onChange={(e) => setBalance(e.target.value)} />
          </FormField>
          <Button type="submit" className="sm:mt-[1.375rem]" disabled={!valid || start.isPending}>
            {start.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            Start
          </Button>
          {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-4">{errors.form}</p>}
        </form>
      </CardContent>
    </Card>
  )
}

/** /accounting/reconciliations — each money account's last finished reconciliation and open draft. */
export function ReconciliationsPage() {
  const me = useAuth()
  const can = useCan()
  const currency = me.organization?.base_currency
  const accounts = useAccountsQuery()
  const list = useReconciliationsQuery()
  const money = (accounts.data ?? []).filter((a) => a.is_money && a.is_active)

  return (
    <div className="flex flex-col gap-6">
      <AccountingHeader description="Match each money account against its bank statement: tick the lines the bank shows until the difference is zero." />
      {accounts.isPending || list.isPending ? (
        <LoadingState rows={4} label="Loading reconciliations" />
      ) : accounts.error || list.error ? (
        <ReconcileError error={accounts.error ?? list.error} onRetry={() => { void accounts.refetch(); void list.refetch() }} />
      ) : money.length === 0 ? (
        <EmptyState title="No money accounts" description="Mark a cash or bank account as a money account in the chart of accounts." />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label="Money accounts">
              <TableHeader>
                <TableRow>
                  <TableHead>Account</TableHead>
                  <TableHead>Last reconciled</TableHead>
                  <TableHead className="text-right">Statement balance</TableHead>
                  <TableHead>Draft</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {money.map((a) => {
                  const last = latestFinished(list.data, a.id)
                  const draft = list.data.find((r) => r.account.id === a.id && r.status === 'draft')
                  return (
                    <TableRow key={a.id} data-testid={`reconcile-${a.code}`}>
                      <TableCell className="text-sm"><span className="font-mono">{a.code}</span> {a.name}{a.account_number && <div className="font-mono text-xs text-muted-foreground">{a.account_number}</div>}</TableCell>
                      <TableCell className="text-sm">{last ? <Link to={`/accounting/reconciliations/${last.id}`} className="underline underline-offset-4">{last.statement_date}</Link> : 'Never'}</TableCell>
                      <TableCell className="text-right font-mono">{last ? formatMoney(last.statement_balance, currency) : ''}</TableCell>
                      <TableCell className="text-sm">{draft ? <Link to={`/accounting/reconciliations/${draft.id}`} className="underline underline-offset-4">Continue ({draft.statement_date})</Link> : '—'}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          {can('accounting.manage') && <StartForm accounts={money.filter((a) => !list.data.some((r) => r.account.id === a.id && r.status === 'draft'))} />}
        </>
      )}
    </div>
  )
}

/** /accounting/reconciliations/:reconciliationId — tick lines (draft) or review a finished one. */
export function ReconcilePage() {
  const { reconciliationId = '' } = useParams()
  const rec = useReconciliationQuery(reconciliationId)
  if (rec.isPending) return <LoadingState rows={8} label="Loading reconciliation" />
  if (rec.error) return <ReconcileError error={rec.error} onRetry={() => void rec.refetch()} />
  // Keyed by status and statement date: finishing, undoing or moving the date (which unticks later
  // lines on the server) starts the ticks again from the server.
  return <ReconcileView key={`${rec.data.id}:${rec.data.status}:${rec.data.statement_date}`} rec={rec.data} />
}

type Filter = 'all' | 'in' | 'out'

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((x) => b.has(x))

function ReconcileView({ rec }: { rec: ReconciliationDetail }) {
  const me = useAuth()
  const can = useCan()
  const navigate = useNavigate()
  const currency = me.organization?.base_currency
  const saveLines = useSaveReconciliationLinesMutation()
  const update = useUpdateReconciliationMutation()
  const act = useReconciliationActionMutation()
  const editable = rec.status === 'draft' && can('accounting.manage')
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(rec.candidates.filter((c) => c.ticked).map((c) => c.id)))
  const [saved, setSaved] = useState<Set<string>>(() => new Set(ticked))
  const [filter, setFilter] = useState<Filter>('all')
  const [statementDate, setStatementDate] = useState(rec.statement_date)
  const [statementBalance, setStatementBalance] = useState(rec.statement_balance)
  const [confirm, setConfirm] = useState<'delete' | 'undo' | null>(null)

  const account = rec.account
  const dirty = !sameSet(ticked, saved)
  const live = reconcileFigures(rec.opening_balance, rec.statement_balance, rec.candidates, ticked)
  const figures = rec.status === 'draft' ? live : { cleared: rec.cleared_balance, difference: rec.difference, balanced: isZeroDecimal(rec.difference) }
  const visible = rec.candidates.filter((c) => (filter === 'in' ? !isZeroDecimal(c.debit) : filter === 'out' ? !isZeroDecimal(c.credit) : true))
  const canUndo = rec.can_undo && can('accounting.manage')
  const busy = saveLines.isPending || act.isPending || update.isPending
  const statementChanged = statementDate !== rec.statement_date || statementBalance.trim() !== rec.statement_balance

  const tick = (ids: string[], on: boolean) =>
    setTicked((t) => {
      const next = new Set(t)
      for (const id of ids) if (on) next.add(id); else next.delete(id)
      return next
    })

  const save = async () => {
    const ids = [...ticked]
    await saveLines.mutateAsync({ id: rec.id, journalLineIds: ids })
    setSaved(new Set(ids))
  }

  const onSave = () => save().then(() => toast.success('Ticked lines saved.'), (err) => toast.error(errorText(err)))

  const onFinish = async () => {
    try {
      if (dirty) await save()
      await act.mutateAsync({ id: rec.id, action: 'finish' })
      toast.success('Reconciliation finished.')
    } catch (err) {
      toast.error(errorText(err))
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <AccountingHeader
        description={`Reconcile ${account.code} ${account.name} against its statement.`}
        actions={(
          <>
            {editable && <Button variant="outline" disabled={busy} onClick={() => setConfirm('delete')}>Delete draft</Button>}
            {editable && <Button variant="outline" disabled={busy || !dirty} onClick={() => void onSave()}>Save</Button>}
            {editable && (
              <Button disabled={busy || !live.balanced || statementChanged} onClick={() => void onFinish()} title={live.balanced ? undefined : 'The difference must be zero'}>
                {act.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                Finish
              </Button>
            )}
            {canUndo && <Button variant="outline" disabled={busy} onClick={() => setConfirm('undo')}>Undo</Button>}
          </>
        )}
      />
      <Link to="/accounting/reconciliations" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
        <ArrowLeftIcon className="size-4" aria-hidden /> All reconciliations
      </Link>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant={rec.status === 'draft' ? 'warning' : 'success'}>{rec.status === 'draft' ? 'Draft' : 'Finished'}</Badge>
        {rec.status === 'finished' && <span className="text-muted-foreground">{[rec.finished_by, rec.finished_at && new Date(rec.finished_at).toLocaleString()].filter(Boolean).join(', ')}</span>}
      </div>

      <div role="status" aria-label="Reconciliation figures" className="grid gap-3 rounded-md border bg-muted/40 p-3 text-sm sm:grid-cols-4">
        <div>Opening <div className="font-mono font-semibold" data-testid="rec-opening">{formatMoney(rec.opening_balance, currency)}</div></div>
        <div>Cleared <div className="font-mono font-semibold" data-testid="rec-cleared">{formatMoney(figures.cleared, currency)}</div></div>
        <div>Statement ({rec.statement_date}) <div className="font-mono font-semibold" data-testid="rec-statement">{formatMoney(rec.statement_balance, currency)}</div></div>
        <div>
          Difference <div className="font-mono font-semibold" data-testid="rec-difference">{formatMoney(figures.difference, currency)}</div>
          {figures.balanced ? <Badge variant="success">Matches the statement</Badge> : <Badge variant="destructive">Not yet matched</Badge>}
        </div>
      </div>

      {editable && (
        <form
          noValidate
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (!SIGNED_MONEY.test(statementBalance.trim()) || !statementDate) return
            update.mutate({ id: rec.id, input: { statement_date: statementDate, statement_balance: statementBalance.trim() } }, {
              onSuccess: () => toast.success('Statement updated.'),
              onError: (err) => toast.error(errorText(err)),
            })
          }}
        >
          <FormField label="Statement date">
            <Input type="date" className="w-40" max={todayIso()} value={statementDate} onChange={(e) => setStatementDate(e.target.value)} />
          </FormField>
          <FormField label="Statement balance">
            <Input inputMode="decimal" className="w-40 text-right font-mono" value={statementBalance} onChange={(e) => setStatementBalance(e.target.value)} />
          </FormField>
          <Button type="submit" variant="outline" disabled={busy || !statementChanged || dirty} title={dirty ? 'Save the ticks first' : undefined}>Update statement</Button>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Select value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <SelectTrigger className="w-44" aria-label="Show lines"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All lines</SelectItem>
            <SelectItem value="in">Money in</SelectItem>
            <SelectItem value="out">Money out</SelectItem>
          </SelectContent>
        </Select>
        {editable && (
          <>
            <Button variant="outline" size="sm" onClick={() => tick(visible.map((c) => c.id), true)}>Tick all</Button>
            <Button variant="outline" size="sm" onClick={() => tick(visible.map((c) => c.id), false)}>Tick none</Button>
          </>
        )}
        {dirty && <span className="text-sm text-muted-foreground">Unsaved changes</span>}
      </div>

      {rec.candidates.length === 0 ? (
        <EmptyState title="No lines to reconcile" description={`Every posting to this account up to ${rec.statement_date} is already reconciled.`} />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table aria-label="Statement lines">
            <TableHeader>
              <TableRow>
                <TableHead className="w-10"><span className="sr-only">Ticked</span></TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Journal</TableHead>
                <TableHead className="hidden md:table-cell">Details</TableHead>
                <TableHead className="text-right">Money in</TableHead>
                <TableHead className="text-right">Money out</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((c) => {
                const number = c.journal_number
                const on = ticked.has(c.id)
                return (
                  <TableRow key={c.id} data-state={on ? 'selected' : undefined}>
                    <TableCell>
                      {editable ? (
                        <Checkbox checked={on} aria-label={`Tick ${number} of ${c.date}`} onCheckedChange={(v) => tick([c.id], v === true)} />
                      ) : on ? (
                        <><CheckIcon className="size-4" aria-hidden /><span className="sr-only">Ticked</span></>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-sm whitespace-nowrap">{c.date}</TableCell>
                    <TableCell className="font-mono text-sm"><Link to={`/accounting/journals/${c.journal_id}`} className="underline underline-offset-4">{number}</Link></TableCell>
                    <TableCell className="hidden text-sm md:table-cell">{c.memo || '—'}{c.source && <div className="text-xs text-muted-foreground"><SourceCell source={c.source} /></div>}</TableCell>
                    <TableCell className="text-right font-mono">{isZeroDecimal(c.debit) ? '' : formatMoney(c.debit)}</TableCell>
                    <TableCell className="text-right font-mono">{isZeroDecimal(c.credit) ? '' : formatMoney(c.credit)}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm === 'undo' ? 'Undo this reconciliation?' : 'Delete this draft?'}
        description={confirm === 'undo' ? 'It returns to draft and its lines become unreconciled until it is finished again.' : 'The ticks are discarded; the journals are not touched.'}
        confirmLabel={confirm === 'undo' ? 'Undo' : 'Delete'}
        destructive={confirm === 'delete'}
        pending={act.isPending}
        onConfirm={() => {
          const action = confirm
          if (!action) return
          act.mutate({ id: rec.id, action }, {
            onSuccess: () => {
              if (action === 'delete') { toast.success('Draft deleted.'); void navigate('/accounting/reconciliations') } else toast.success('Reconciliation reopened as a draft.')
            },
            onError: (err) => toast.error(errorText(err)),
            onSettled: () => setConfirm(null),
          })
        }}
      />
    </div>
  )
}

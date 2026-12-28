import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeftIcon, CheckIcon, Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { InDesignOrder, PageFields, PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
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
import { accountName } from '@/features/accounting/labels'
import { AccountingHeader } from '@/features/accounting/pages/accounts-page'
import { SourceCell } from '@/features/accounting/pages/journal-pages'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { translate, useI18n, useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { fieldErrorMap } from '@/lib/forms'
import { isZeroDecimal } from '@/lib/money'

const todayIso = () => new Date().toLocaleDateString('en-CA')
const SIGNED_MONEY = /^-?\d+(\.\d{1,2})?$/
const errorText = reconcileErrorText

/** A 403 here means the user is limited to some branches: reconciliation covers them all. */
function ReconcileError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return error instanceof ApiError && error.status === 403
    ? <ErrorState title={translate('accounting.reconcile.allBranchesTitle')} error={new Error(reconcileErrorText(error))} />
    : <ErrorState error={error} onRetry={onRetry} />
}

/** Mounted with the money accounts loaded: opens a draft and goes to it. */
function StartForm({ accounts }: { accounts: { id: string; code: string; name: string }[] }) {
  const navigate = useNavigate()
  const i18n = useI18n()
  const { t } = i18n
  const start = useStartReconciliationMutation()
  const [accountId, setAccountId] = useState('')
  const [date, setDate] = useState(todayIso)
  const [balance, setBalance] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const valid = accountId !== '' && date !== '' && SIGNED_MONEY.test(balance.trim())

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('accounting.reconcile.start')}</CardTitle>
        <CardDescription>{t('accounting.reconcile.startHint')}</CardDescription>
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
          <FormField label={t('accounting.col.account')} error={errors.account_id}>
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger className="w-full" aria-label={t('accounting.reconcile.accountAria')}><SelectValue placeholder={t('accounting.reconcile.chooseAccount')} /></SelectTrigger>
              <SelectContent>{accounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.code} {accountName(i18n, a)}</SelectItem>)}</SelectContent>
            </Select>
          </FormField>
          <FormField label={t('accounting.reconcile.statementDate')} error={errors.statement_date}>
            <Input type="date" className="w-40" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
          </FormField>
          <FormField label={t('accounting.reconcile.statementBalance')} error={errors.statement_balance}>
            <Input inputMode="decimal" className="w-40 text-right font-mono" value={balance} onChange={(e) => setBalance(e.target.value)} />
          </FormField>
          <Button type="submit" className="sm:mt-[1.375rem]" disabled={!valid || start.isPending}>
            {start.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('accounting.reconcile.startButton')}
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
  const i18n = useI18n()
  const { t, money: formatMoney } = i18n
  const currency = me.organization?.base_currency
  const accounts = useAccountsQuery()
  const list = useReconciliationsQuery()
  const money = (accounts.data ?? []).filter((a) => a.is_money && a.is_active)

  return (
    <div className="flex flex-col gap-6">
      <AccountingHeader description={t('accounting.reconcile.description')} />
      <PagePart id="table">
        {accounts.isPending || list.isPending ? (
          <LoadingState rows={4} label={t('accounting.reconcile.loadingAll')} />
        ) : accounts.error || list.error ? (
          <ReconcileError error={accounts.error ?? list.error} onRetry={() => { void accounts.refetch(); void list.refetch() }} />
        ) : money.length === 0 ? (
          <EmptyState title={t('accounting.reconcile.noMoney')} description={t('accounting.reconcile.noMoneyHint')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={t('accounting.reconcile.moneyAccounts')}>
                <TableHeader>
                  <TableRow>
                    <TableHead column="account">{t('accounting.col.account')}</TableHead>
                    <TableHead column="last">{t('accounting.reconcile.last')}</TableHead>
                    <TableHead column="statement_balance" className="text-right">{t('accounting.reconcile.statementBalance')}</TableHead>
                    <TableHead column="draft">{t('accounting.reconcile.draft')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {money.map((a) => {
                    const last = latestFinished(list.data, a.id)
                    const draft = list.data.find((r) => r.account.id === a.id && r.status === 'draft')
                    return (
                      <TableRow key={a.id} data-testid={`reconcile-${a.code}`}>
                        <TableCell column="account" className="text-sm"><span className="font-mono">{a.code}</span> {accountName(i18n, a)}{a.account_number && <div className="font-mono text-xs text-muted-foreground">{a.account_number}</div>}</TableCell>
                        <TableCell column="last" className="text-sm">{last ? <Link to={`/accounting/reconciliations/${last.id}`} className="underline underline-offset-4">{last.statement_date}</Link> : t('accounting.reconcile.never')}</TableCell>
                        <TableCell column="statement_balance" className="text-right font-mono">{last ? formatMoney(last.statement_balance, currency) : ''}</TableCell>
                        <TableCell column="draft" className="text-sm">{draft ? <Link to={`/accounting/reconciliations/${draft.id}`} className="underline underline-offset-4">{t('accounting.reconcile.continue', { date: draft.statement_date })}</Link> : '—'}</TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
            {can('accounting.manage') && <PagePart id="start"><StartForm accounts={money.filter((a) => !list.data.some((r) => r.account.id === a.id && r.status === 'draft'))} /></PagePart>}
          </>
        )}
      </PagePart>
    </div>
  )
}

/** /accounting/reconciliations/:reconciliationId — tick lines (draft) or review a finished one. */
export function ReconcilePage() {
  const { reconciliationId = '' } = useParams()
  const rec = useReconciliationQuery(reconciliationId)
  const t = useT()
  if (rec.isPending) return <PagePart id="lines"><LoadingState rows={8} label={t('accounting.reconcile.loading')} /></PagePart>
  if (rec.error) return <PagePart id="lines"><ReconcileError error={rec.error} onRetry={() => void rec.refetch()} /></PagePart>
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
  const i18n = useI18n()
  const { t, money: formatMoney, dateTime } = i18n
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
  // UX-AC-01: unsaved ticks are not left without a question (off when the draft is deleted).
  const leavingRef = useRef(false)
  // UX-AC-04: why Finish is off, said on the page rather than only in a tooltip.
  const finishBlocked = !editable || busy ? null : statementChanged ? t('accounting.reconcile.updateFirst') : !live.balanced ? t('accounting.reconcile.finishNeedsZero') : null

  const tick = (ids: string[], on: boolean) =>
    setTicked((current) => {
      const next = new Set(current)
      for (const id of ids) if (on) next.add(id); else next.delete(id)
      return next
    })

  const save = async () => {
    const ids = [...ticked]
    await saveLines.mutateAsync({ id: rec.id, journalLineIds: ids })
    setSaved(new Set(ids))
  }

  const onSave = () => save().then(() => toast.success(t('accounting.reconcile.saved')), (err) => toast.error(errorText(err)))

  const onFinish = async () => {
    try {
      if (dirty) await save()
      await act.mutateAsync({ id: rec.id, action: 'finish' })
      toast.success(t('accounting.reconcile.finished'))
    } catch (err) {
      toast.error(errorText(err))
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <AccountingHeader
        description={t('accounting.reconcile.of', { account: `${account.code} ${accountName(i18n, account)}` })}
        actions={(
          <>
            {editable && <PageItem id="delete_draft">{(words) => <Button variant="outline" disabled={busy} onClick={() => setConfirm('delete')}>{words(t('accounting.reconcile.deleteDraft'))}</Button>}</PageItem>}
            {editable && <PageItem id="save">{(words) => <Button variant="outline" disabled={busy || !dirty} onClick={() => void onSave()}>{words(t('common.save'))}</Button>}</PageItem>}
            {editable && (
              <PageItem id="finish">
                {(words) => (
                  <Button disabled={busy || !live.balanced || statementChanged} onClick={() => void onFinish()} title={live.balanced ? undefined : t('accounting.reconcile.mustBeZero')}>
                    {act.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                    {words(t('accounting.reconcile.finish'))}
                  </Button>
                )}
              </PageItem>
            )}
            {canUndo && <PageItem id="undo">{(words) => <Button variant="outline" disabled={busy} onClick={() => setConfirm('undo')}>{words(t('accounting.reconcile.undo'))}</Button>}</PageItem>}
          </>
        )}
      />
      <UnsavedGuard when={editable && dirty} leavingRef={leavingRef} />
      <PagePart id="back">
        <PageItem id="link">
          {(words) => (
            <Link to="/accounting/reconciliations" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              <ArrowLeftIcon className="size-4" aria-hidden /> {words(t('accounting.reconcile.all'))}
            </Link>
          )}
        </PageItem>
      </PagePart>

      <PagePart id="status">
        <PageItems className="flex flex-wrap items-center gap-2 text-sm">
          <PageItem id="state"><Badge variant={rec.status === 'draft' ? 'warning' : 'success'}>{rec.status === 'draft' ? t('accounting.reconcile.draft') : t('accounting.reconcile.statusFinished')}</Badge></PageItem>
          {rec.status === 'finished' && <PageItem id="finished_by"><span className="text-muted-foreground">{[rec.finished_by, rec.finished_at && dateTime(rec.finished_at)].filter(Boolean).join(', ')}</span></PageItem>}
          {finishBlocked && <PageItem id="finish_blocked"><span className="text-muted-foreground" data-testid="finish-blocked">{finishBlocked}</span></PageItem>}
        </PageItems>
      </PagePart>

      <PagePart id="figures">
        <PageFields role="status" aria-label={t('accounting.reconcile.figures')} className="grid gap-3 rounded-md border bg-muted/40 p-3 text-sm sm:grid-cols-4">
          <PageItem id="opening">{(words) => <div>{words(t('accounting.reconcile.opening'))} <div className="font-mono font-semibold" data-testid="rec-opening">{formatMoney(rec.opening_balance, currency)}</div></div>}</PageItem>
          <PageItem id="cleared">{(words) => <div>{words(t('accounting.reconcile.cleared'))} <div className="font-mono font-semibold" data-testid="rec-cleared">{formatMoney(figures.cleared, currency)}</div></div>}</PageItem>
          <PageItem id="statement"><div>{t('accounting.reconcile.statement', { date: rec.statement_date })} <div className="font-mono font-semibold" data-testid="rec-statement">{formatMoney(rec.statement_balance, currency)}</div></div></PageItem>
          <PageItem id="difference">
            {(words) => (
              <div>
                {words(t('accounting.reconcile.difference'))} <div className="font-mono font-semibold" data-testid="rec-difference">{formatMoney(figures.difference, currency)}</div>
                {figures.balanced ? <Badge variant="success">{t('accounting.reconcile.matches')}</Badge> : <Badge variant="destructive">{t('accounting.reconcile.notMatched')}</Badge>}
              </div>
            )}
          </PageItem>
        </PageFields>
      </PagePart>

      <PagePart id="statement">
      {editable && (
        <form
          noValidate
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (!SIGNED_MONEY.test(statementBalance.trim()) || !statementDate) return
            update.mutate({ id: rec.id, input: { statement_date: statementDate, statement_balance: statementBalance.trim() } }, {
              onSuccess: () => toast.success(t('accounting.reconcile.statementUpdated')),
              onError: (err) => toast.error(errorText(err)),
            })
          }}
        >
          <InDesignOrder>
          <FormField name="statement_date" label={t('accounting.reconcile.statementDate')}>
            <Input type="date" className="w-40" max={todayIso()} value={statementDate} onChange={(e) => setStatementDate(e.target.value)} />
          </FormField>
          <FormField name="statement_balance" label={t('accounting.reconcile.statementBalance')}>
            <Input inputMode="decimal" className="w-40 text-right font-mono" value={statementBalance} onChange={(e) => setStatementBalance(e.target.value)} />
          </FormField>
          <PageItem id="update">{(words) => <Button type="submit" variant="outline" disabled={busy || !statementChanged || dirty} title={dirty ? t('accounting.reconcile.saveTicksFirst') : undefined}>{words(t('accounting.reconcile.updateStatement'))}</Button>}</PageItem>
          </InDesignOrder>
        </form>
      )}
      </PagePart>

      <PagePart id="ticking">
        <PageItems className="flex flex-wrap items-center gap-3">
          <PageItem id="show">
            <Select value={filter} onValueChange={(v) => setFilter(v as Filter)}>
              <SelectTrigger className="w-44" aria-label={t('accounting.reconcile.showLines')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('accounting.reconcile.allLines')}</SelectItem>
                <SelectItem value="in">{t('accounting.reconcile.moneyIn')}</SelectItem>
                <SelectItem value="out">{t('accounting.reconcile.moneyOut')}</SelectItem>
              </SelectContent>
            </Select>
          </PageItem>
          {editable && (
            <>
              <PageItem id="tick_all">{(words) => <Button variant="outline" size="sm" onClick={() => tick(visible.map((c) => c.id), true)}>{words(t('accounting.reconcile.tickAll'))}</Button>}</PageItem>
              <PageItem id="tick_none">{(words) => <Button variant="outline" size="sm" onClick={() => tick(visible.map((c) => c.id), false)}>{words(t('accounting.reconcile.tickNone'))}</Button>}</PageItem>
            </>
          )}
          {dirty && <PageItem id="unsaved">{(words) => <span className="text-sm text-muted-foreground">{words(t('accounting.reconcile.unsaved'))}</span>}</PageItem>}
        </PageItems>
      </PagePart>

      <PagePart id="lines">
      {rec.candidates.length === 0 ? (
        <EmptyState title={t('accounting.reconcile.noLines')} description={t('accounting.reconcile.noLinesHint', { date: rec.statement_date })} />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table aria-label={t('accounting.reconcile.lines')}>
            <TableHeader>
              <TableRow>
                <TableHead column="ticked" className="w-10"><span className="sr-only">{t('accounting.reconcile.ticked')}</span></TableHead>
                <TableHead column="date">{t('accounting.col.date')}</TableHead>
                <TableHead column="journal">{t('accounting.col.journal')}</TableHead>
                <TableHead column="details" className="hidden md:table-cell">{t('accounting.col.details')}</TableHead>
                <TableHead column="money_in" className="text-right">{t('accounting.reconcile.moneyIn')}</TableHead>
                <TableHead column="money_out" className="text-right">{t('accounting.reconcile.moneyOut')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((c) => {
                const number = c.journal_number
                const on = ticked.has(c.id)
                return (
                  <TableRow key={c.id} data-state={on ? 'selected' : undefined}>
                    <TableCell column="ticked">
                      {editable ? (
                        <Checkbox checked={on} aria-label={t('accounting.reconcile.tick', { number, date: c.date })} onCheckedChange={(v) => tick([c.id], v === true)} />
                      ) : on ? (
                        <><CheckIcon className="size-4" aria-hidden /><span className="sr-only">{t('accounting.reconcile.ticked')}</span></>
                      ) : null}
                    </TableCell>
                    <TableCell column="date" className="text-sm whitespace-nowrap">{c.date}</TableCell>
                    <TableCell column="journal" className="font-mono text-sm"><Link to={`/accounting/journals/${c.journal_id}`} className="underline underline-offset-4">{number}</Link></TableCell>
                    <TableCell column="details" className="hidden text-sm md:table-cell">{c.memo || '—'}{c.source && <div className="text-xs text-muted-foreground"><SourceCell source={c.source} /></div>}</TableCell>
                    <TableCell column="money_in" className="text-right font-mono">{isZeroDecimal(c.debit) ? '' : formatMoney(c.debit)}</TableCell>
                    <TableCell column="money_out" className="text-right font-mono">{isZeroDecimal(c.credit) ? '' : formatMoney(c.credit)}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
      </PagePart>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm === 'undo' ? t('accounting.reconcile.undoTitle') : t('accounting.reconcile.deleteTitle')}
        description={confirm === 'undo' ? t('accounting.reconcile.undoHint') : t('accounting.reconcile.deleteHint')}
        confirmLabel={confirm === 'undo' ? t('accounting.reconcile.undo') : t('accounting.reconcile.delete')}
        destructive={confirm === 'delete'}
        pending={act.isPending}
        onConfirm={() => {
          const action = confirm
          if (!action) return
          act.mutate({ id: rec.id, action }, {
            onSuccess: () => {
              if (action === 'delete') { leavingRef.current = true; toast.success(t('accounting.reconcile.draftDeleted')); void navigate('/accounting/reconciliations') } else toast.success(t('accounting.reconcile.reopened'))
            },
            onError: (err) => toast.error(errorText(err)),
            onSettled: () => setConfirm(null),
          })
        }}
      />
    </div>
  )
}

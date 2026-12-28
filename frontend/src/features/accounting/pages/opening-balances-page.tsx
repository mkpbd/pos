import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageForm, PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ACCOUNT_TYPES, bookErrors, draftInput, draftTotals, useAccountsQuery, useCurrentOpeningQuery, useOpeningBalancesMutation, type AccountRow, type DraftLine, type JournalDetail } from '@/features/accounting/api'
import { accountName } from '@/features/accounting/labels'
import { AccountingHeader } from '@/features/accounting/pages/accounts-page'
import { useAuth } from '@/features/auth/use-auth'
import { isRetryable } from '@/features/returns/api'
import { useI18n, useT } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'
import { compareDecimal, isZeroDecimal } from '@/lib/money'

const NONE = 'none'
const todayIso = () => new Date().toLocaleDateString('en-CA')

type Amounts = Record<string, { debit: string; credit: string }>

/** The amounts of the opening journal in force (its balancing line excluded), to start the grid from. */
function amountsOf(current: JournalDetail | null): Amounts {
  const out: Amounts = {}
  for (const l of current?.lines ?? []) {
    out[l.account.id] = { debit: isZeroDecimal(l.debit) ? '' : l.debit, credit: isZeroDecimal(l.credit) ? '' : l.credit }
  }
  return out
}

/** Whether typed amounts differ from the ones the grid started from (blank and whitespace alike). */
function amountsChanged(a: Amounts, b: Amounts): boolean {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].some((id) =>
    (a[id]?.debit ?? '').trim() !== (b[id]?.debit ?? '').trim() || (a[id]?.credit ?? '').trim() !== (b[id]?.credit ?? '').trim())
}

/** /accounting/opening-balances — balances carried in from before, posted as one `opening` journal per branch (or the organization). */
export function OpeningBalancesPage() {
  const accounts = useAccountsQuery()
  const t = useT()
  const [branchId, setBranchId] = useState(NONE)
  const current = useCurrentOpeningQuery(branchId === NONE ? null : branchId)

  if (accounts.isPending || current.isPending) return <PagePart id="lines"><LoadingState rows={8} label={t('accounting.opening.loading')} /></PagePart>
  if (accounts.error) return <PagePart id="lines"><ErrorState error={accounts.error} onRetry={() => accounts.refetch()} /></PagePart>
  if (current.error) return <PagePart id="lines"><ErrorState error={current.error} onRetry={() => current.refetch()} /></PagePart>
  // Keyed by branch and journal: switching branch (or posting) starts the grid from what is in force.
  return <OpeningForm key={`${branchId}:${current.data?.id ?? 'none'}`} accounts={accounts.data} current={current.data} branchId={branchId} onBranch={setBranchId} />
}

function OpeningForm({ accounts, current, branchId, onBranch }: { accounts: AccountRow[]; current: JournalDetail | null; branchId: string; onBranch: (id: string) => void }) {
  const me = useAuth()
  const navigate = useNavigate()
  const i18n = useI18n()
  const { t, money: formatMoney } = i18n
  const currency = me.organization?.base_currency
  const save = useOpeningBalancesMutation()
  const [start] = useState(() => ({ date: current?.date ?? todayIso(), amounts: amountsOf(current) }))
  const [date, setDate] = useState(start.date)
  const [amounts, setAmounts] = useState<Amounts>(start.amounts)
  // UX-AC-01 / UX-AC-02: typed amounts are not lost to a link or a branch switch without a question.
  const dirty = date !== start.date || amountsChanged(amounts, start.amounts)
  const leavingRef = useRef(false)
  const [switchTo, setSwitchTo] = useState<string | null>(null)
  const branchLabel = (id: string) => (id === NONE ? t('accounting.noBranch') : (me.branches.find((b) => b.id === id)?.name ?? t('accounting.otherBranch')))
  const chooseBranch = (id: string) => { if (id === branchId) return; if (dirty) setSwitchTo(id); else onBranch(id) }
  const [errors, setErrors] = useState<Record<string, string>>({})
  const pending = useRef<{ fingerprint: string; key: string } | null>(null)

  // The balancing side goes to opening balance equity, so it is not entered here.
  const equity = accounts.find((a) => a.system_key === 'opening_equity')
  const rows = accounts.filter((a) => a.is_active && a.system_key !== 'opening_equity')
  const lines: DraftLine[] = rows
    .map((a) => ({ accountId: a.id, debit: amounts[a.id]?.debit ?? '', credit: amounts[a.id]?.credit ?? '', description: '' }))
    .filter((l) => l.debit.trim() || l.credit.trim())
  const totals = draftTotals(lines)
  const ready = lines.length > 0 && !totals.invalid
  // Debits above credits leave a credit to equity, and the reverse.
  const side = compareDecimal(totals.debit, totals.credit) > 0 ? 'credited' : 'debited'
  const set = (id: string, patch: Partial<{ debit: string; credit: string }>) =>
    setAmounts((m) => ({ ...m, [id]: { debit: '', credit: '', ...m[id], ...patch } }))

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!ready) return
    const input = { date, branch_id: branchId === NONE ? null : branchId, lines: draftInput(lines) }
    const fingerprint = JSON.stringify(input)
    if (pending.current?.fingerprint !== fingerprint) pending.current = { fingerprint, key: crypto.randomUUID() }
    save.mutate({ input, idempotencyKey: pending.current.key }, {
      onSuccess: (j) => {
        pending.current = null
        if (j) {
          leavingRef.current = true
          toast.success(t('accounting.opening.posted', { number: j.number }))
          void navigate(`/accounting/journals/${j.id}`)
        } else toast.success(t('accounting.opening.cleared'))
      },
      onError: (err) => { if (!isRetryable(err)) pending.current = null; setErrors(bookErrors(err)) },
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <AccountingHeader description={t('accounting.opening.description')} />
      <UnsavedGuard when={dirty} leavingRef={leavingRef} />
      <PagePart id="in_force">
        {current && (
          <PageItem id="text">
            <p className="text-sm text-muted-foreground" data-testid="opening-current">
              {rich(t('accounting.opening.inForce', { date: current.date }), { journal: <Link to={`/accounting/journals/${current.id}`} className="font-mono underline underline-offset-4">{current.number}</Link> })}
            </p>
          </PageItem>
        )}
      </PagePart>
      <PageForm errors={errors} noValidate onSubmit={submit} className="flex flex-col gap-4">
        <PagePart id="details">
        <PageFields className="grid gap-4 sm:max-w-xl sm:grid-cols-2">
          <FormField name="date" label={t('accounting.opening.asOf')} error={errors.date}>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value || date)} />
          </FormField>
          <FormField name="branch_id" label={t('accounting.branch')} error={errors.branch_id}>
            {(label) => (
              <Select value={branchId} onValueChange={chooseBranch}>
                <SelectTrigger className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t('accounting.noBranch')}</SelectItem>
                  {me.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </FormField>
        </PageFields>
        </PagePart>

        <PagePart id="lines">
        <div className="overflow-x-auto rounded-md border">
          <Table aria-label={t('accounting.opening.table')}>
            <TableHeader>
              <TableRow>
                <TableHead column="account">{t('accounting.col.account')}</TableHead>
                <TableHead column="type" className="hidden sm:table-cell">{t('accounting.account.type')}</TableHead>
                <TableHead column="debit" className="w-36 text-right">{t('accounting.col.debit')}</TableHead>
                <TableHead column="credit" className="w-36 text-right">{t('accounting.col.credit')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((a) => (
                <TableRow key={a.id}>
                  <TableCell column="account" className="text-sm"><span className="font-mono">{a.code}</span> {accountName(i18n, a)}</TableCell>
                  <TableCell column="type" className="hidden text-sm sm:table-cell">{ACCOUNT_TYPES[a.type] ?? a.type}</TableCell>
                  <TableCell column="debit"><Input aria-label={t('accounting.opening.debitOf', { code: a.code })} inputMode="decimal" className="text-right font-mono" value={amounts[a.id]?.debit ?? ''} onChange={(e) => set(a.id, { debit: e.target.value, ...(e.target.value.trim() ? { credit: '' } : {}) })} /></TableCell>
                  <TableCell column="credit"><Input aria-label={t('accounting.opening.creditOf', { code: a.code })} inputMode="decimal" className="text-right font-mono" value={amounts[a.id]?.credit ?? ''} onChange={(e) => set(a.id, { credit: e.target.value, ...(e.target.value.trim() ? { debit: '' } : {}) })} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        </PagePart>

        <PagePart id="balance">
        <PageItems role="status" aria-label={t('accounting.opening.preview')} className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-md border bg-muted/40 p-3 text-sm">
          <PageItem id="debits">{(words) => <span>{words(t('accounting.balance.debits'))} <span className="font-mono font-semibold" data-testid="opening-debit">{formatMoney(totals.debit, currency)}</span></span>}</PageItem>
          <PageItem id="credits">{(words) => <span>{words(t('accounting.balance.credits'))} <span className="font-mono font-semibold" data-testid="opening-credit">{formatMoney(totals.credit, currency)}</span></span>}</PageItem>
          <PageItem id="balancing">
          <span data-testid="opening-balancing">
            {isZeroDecimal(totals.difference)
              ? t('accounting.opening.balanced')
              : t(side === 'credited' ? 'accounting.opening.credited' : 'accounting.opening.debited', { account: equity ? `${equity.code} ${accountName(i18n, equity)}` : t('accounting.opening.equity'), amount: formatMoney(totals.difference.replace(/^-/, ''), currency) })}
          </span>
          </PageItem>
        </PageItems>
        {totals.invalid && <PageItem id="rule">{(words) => <p className="text-sm text-muted-foreground">{words(t('accounting.opening.rule'))}</p>}</PageItem>}
        {(errors.form || errors.lines) && <p role="alert" className="text-sm text-destructive">{errors.form ?? errors.lines}</p>}
        </PagePart>
        <PagePart id="actions">
          <PageItem id="post">
            {(words) => (
              <Button type="submit" className="self-start" disabled={!ready || save.isPending}>
                {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {words(t('accounting.opening.post'))}
              </Button>
            )}
          </PageItem>
        </PagePart>
      </PageForm>
      <ConfirmDialog
        open={switchTo !== null}
        onOpenChange={(o) => !o && setSwitchTo(null)}
        title={t('accounting.opening.switchTitle', { branch: switchTo === null ? '' : branchLabel(switchTo) })}
        description={t('accounting.opening.switchText')}
        confirmLabel={t('accounting.opening.switch')}
        onConfirm={() => { const id = switchTo; setSwitchTo(null); if (id !== null) onBranch(id) }}
      />
    </div>
  )
}

import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ACCOUNT_TYPES, draftInput, draftTotals, useAccountsQuery, useCurrentOpeningQuery, useOpeningBalancesMutation, type AccountRow, type DraftLine, type JournalDetail } from '@/features/accounting/api'
import { AccountingHeader } from '@/features/accounting/pages/accounts-page'
import { useAuth } from '@/features/auth/use-auth'
import { isRetryable } from '@/features/returns/api'
import { fieldErrorMap } from '@/lib/forms'
import { compareDecimal, formatMoney, isZeroDecimal } from '@/lib/money'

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

/** /accounting/opening-balances — balances carried in from before, posted as one `opening` journal per branch (or the organization). */
export function OpeningBalancesPage() {
  const accounts = useAccountsQuery()
  const [branchId, setBranchId] = useState(NONE)
  const current = useCurrentOpeningQuery(branchId === NONE ? null : branchId)

  if (accounts.isPending || current.isPending) return <LoadingState rows={8} label="Loading opening balances" />
  if (accounts.error) return <ErrorState error={accounts.error} onRetry={() => accounts.refetch()} />
  if (current.error) return <ErrorState error={current.error} onRetry={() => current.refetch()} />
  // Keyed by branch and journal: switching branch (or posting) starts the grid from what is in force.
  return <OpeningForm key={`${branchId}:${current.data?.id ?? 'none'}`} accounts={accounts.data} current={current.data} branchId={branchId} onBranch={setBranchId} />
}

function OpeningForm({ accounts, current, branchId, onBranch }: { accounts: AccountRow[]; current: JournalDetail | null; branchId: string; onBranch: (id: string) => void }) {
  const me = useAuth()
  const navigate = useNavigate()
  const currency = me.organization?.base_currency
  const save = useOpeningBalancesMutation()
  const [date, setDate] = useState(current?.date ?? todayIso())
  const [amounts, setAmounts] = useState<Amounts>(() => amountsOf(current))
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
          toast.success(`Opening balances posted as ${j.number}.`)
          void navigate(`/accounting/journals/${j.id}`)
        } else toast.success('Opening balances cleared.')
      },
      onError: (err) => { if (!isRetryable(err)) pending.current = null; setErrors(fieldErrorMap(err)) },
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <AccountingHeader description="What each account held on the day you start keeping the books here. The difference is balanced against opening balance equity." />
      {current && (
        <p className="text-sm text-muted-foreground" data-testid="opening-current">
          In force: <Link to={`/accounting/journals/${current.id}`} className="font-mono underline underline-offset-4">{current.number}</Link> of {current.date}. Posting again reverses it and replaces it with these amounts.
        </p>
      )}
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:max-w-xl sm:grid-cols-2">
          <FormField label="As of" error={errors.date}>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value || date)} />
          </FormField>
          <FormField label="Branch" error={errors.branch_id}>
            <Select value={branchId} onValueChange={onBranch}>
              <SelectTrigger className="w-full" aria-label="Branch"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No branch (organization)</SelectItem>
                {me.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </FormField>
        </div>

        <div className="overflow-x-auto rounded-md border">
          <Table aria-label="Opening balances">
            <TableHeader>
              <TableRow>
                <TableHead>Account</TableHead>
                <TableHead className="hidden sm:table-cell">Type</TableHead>
                <TableHead className="w-36 text-right">Debit</TableHead>
                <TableHead className="w-36 text-right">Credit</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="text-sm"><span className="font-mono">{a.code}</span> {a.name}</TableCell>
                  <TableCell className="hidden text-sm sm:table-cell">{ACCOUNT_TYPES[a.type] ?? a.type}</TableCell>
                  <TableCell><Input aria-label={`${a.code} debit`} inputMode="decimal" className="text-right font-mono" value={amounts[a.id]?.debit ?? ''} onChange={(e) => set(a.id, { debit: e.target.value, ...(e.target.value.trim() ? { credit: '' } : {}) })} /></TableCell>
                  <TableCell><Input aria-label={`${a.code} credit`} inputMode="decimal" className="text-right font-mono" value={amounts[a.id]?.credit ?? ''} onChange={(e) => set(a.id, { credit: e.target.value, ...(e.target.value.trim() ? { debit: '' } : {}) })} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <div role="status" aria-label="Balancing preview" className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-md border bg-muted/40 p-3 text-sm">
          <span>Debits <span className="font-mono font-semibold" data-testid="opening-debit">{formatMoney(totals.debit, currency)}</span></span>
          <span>Credits <span className="font-mono font-semibold" data-testid="opening-credit">{formatMoney(totals.credit, currency)}</span></span>
          <span data-testid="opening-balancing">
            {isZeroDecimal(totals.difference)
              ? 'Balanced: nothing goes to opening balance equity.'
              : `${equity ? `${equity.code} ${equity.name}` : 'Opening balance equity'} is ${side} ${formatMoney(totals.difference.replace(/^-/, ''), currency)}.`}
          </span>
        </div>
        {totals.invalid && <p className="text-sm text-muted-foreground">Amounts go on one side only, with up to 2 decimals.</p>}
        {(errors.form || errors.lines) && <p role="alert" className="text-sm text-destructive">{errors.form ?? errors.lines}</p>}
        <Button type="submit" className="self-start" disabled={!ready || save.isPending}>
          {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          Post opening balances
        </Button>
      </form>
    </div>
  )
}

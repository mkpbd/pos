import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArrowLeftRightIcon, CheckIcon } from 'lucide-react'
import { ExportMenu } from '@/components/common/export-menu'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { sourceLabel, useAccountsQuery, useLedgerQuery } from '@/features/accounting/api'
import { AccountingHeader } from '@/features/accounting/pages/accounts-page'
import { TransferDialog } from '@/features/accounting/pages/transfer-dialog'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { formatMoney, isZeroDecimal } from '@/lib/money'

const ALL = 'all'
const todayIso = () => new Date().toLocaleDateString('en-CA')
const monthStartIso = () => `${todayIso().slice(0, 8)}01`

/** /accounting/ledger?account= — one account's lines with a running balance. */
export function LedgerPage() {
  const me = useAuth()
  const currency = me.organization?.base_currency
  const [search, setSearch] = useSearchParams()
  const accountId = search.get('account')
  const [from, setFrom] = useState(monthStartIso)
  const [to, setTo] = useState(todayIso)
  const [branchId, setBranchId] = useState(ALL)
  const accounts = useAccountsQuery()
  const params = { date_from: from, date_to: to, branch_id: branchId === ALL ? undefined : branchId }
  const ledger = useLedgerQuery(accountId, params)
  const can = useCan()
  const [transferring, setTransferring] = useState(false)
  // Money accounts show which lines a bank reconciliation has ticked off, and can transfer.
  const isMoney = (accounts.data ?? []).some((a) => a.id === accountId && a.is_money)
  const extra = isMoney ? 1 : 0

  return (
    <div className="flex flex-col gap-6">
      <AccountingHeader
        description="Every posting to one account, with the balance after each line."
        actions={accountId && (
          <>
            {isMoney && can('accounting.manage') && <Button variant="outline" onClick={() => setTransferring(true)}><ArrowLeftRightIcon data-icon="inline-start" /> Transfer money</Button>}
            <ExportMenu list="accountLedger" pathParams={{ account: accountId }} query={params} disabled={!ledger.data || ledger.isFetching} />
          </>
        )}
      />
      <div className="flex flex-wrap items-end gap-3">
        <Select value={accountId ?? ''} onValueChange={(v) => setSearch({ account: v }, { replace: true })}>
          <SelectTrigger className="w-64" aria-label="Ledger account"><SelectValue placeholder={accounts.isPending ? 'Loading…' : 'Choose an account'} /></SelectTrigger>
          <SelectContent>{(accounts.data ?? []).map((a) => <SelectItem key={a.id} value={a.id}>{a.code} {a.name}</SelectItem>)}</SelectContent>
        </Select>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ledger-from">From</Label>
          <Input id="ledger-from" type="date" className="w-40" value={from} max={to} onChange={(e) => setFrom(e.target.value || from)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ledger-to">To</Label>
          <Input id="ledger-to" type="date" className="w-40" value={to} min={from} onChange={(e) => setTo(e.target.value || to)} />
        </div>
        <Select value={branchId} onValueChange={setBranchId}>
          <SelectTrigger className="w-48" aria-label="Ledger branch"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All branches</SelectItem>
            {me.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {!accountId ? (
        <EmptyState title="Choose an account" description="Pick an account above, or open one from the chart of accounts." />
      ) : ledger.isPending ? (
        <LoadingState rows={6} label="Loading ledger" />
      ) : ledger.error ? (
        <ErrorState error={ledger.error} onRetry={() => ledger.refetch()} />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table aria-label={`Ledger of ${ledger.data.account.code} ${ledger.data.account.name}`}>
            {currency && <caption className="sr-only">Amounts in {currency}</caption>}
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Journal</TableHead>
                <TableHead className="hidden md:table-cell">Details</TableHead>
                <TableHead className="text-right">Debit</TableHead>
                <TableHead className="text-right">Credit</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                {isMoney && <TableHead className="text-center">Reconciled</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow className="bg-muted/40">
                <TableCell colSpan={5} className="font-medium">Opening balance</TableCell>
                <TableCell className="text-right font-mono font-medium" data-testid="ledger-opening">{formatMoney(ledger.data.opening_balance)}</TableCell>
                {isMoney && <TableCell />}
              </TableRow>
              {ledger.data.lines.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="text-sm whitespace-nowrap">{l.date}</TableCell>
                  <TableCell className="font-mono text-sm"><Link to={`/accounting/journals/${l.journal.id}`} className="underline underline-offset-4">{l.journal.number}</Link></TableCell>
                  <TableCell className="hidden text-sm md:table-cell">
                    {l.description || l.memo || '—'}
                    {l.source && <div className="text-xs text-muted-foreground">{sourceLabel(l.source.type)} {l.source.number}</div>}
                  </TableCell>
                  <TableCell className="text-right font-mono">{isZeroDecimal(l.debit) ? '' : formatMoney(l.debit)}</TableCell>
                  <TableCell className="text-right font-mono">{isZeroDecimal(l.credit) ? '' : formatMoney(l.credit)}</TableCell>
                  <TableCell className="text-right font-mono">{formatMoney(l.balance)}</TableCell>
                  {isMoney && (
                    <TableCell className="text-center" data-testid={`reconciled-${l.id}`}>
                      {l.reconciled && <><CheckIcon className="inline size-4 text-success-soft-foreground" aria-hidden /><span className="sr-only">Reconciled</span></>}
                    </TableCell>
                  )}
                </TableRow>
              ))}
              {ledger.data.lines.length === 0 && (
                <TableRow><TableCell colSpan={6 + extra} className="text-center text-sm text-muted-foreground">No postings in this period.</TableCell></TableRow>
              )}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={3} className="font-semibold">Closing balance</TableCell>
                <TableCell className="text-right font-mono" data-testid="ledger-total-debit">{formatMoney(ledger.data.total_debit)}</TableCell>
                <TableCell className="text-right font-mono" data-testid="ledger-total-credit">{formatMoney(ledger.data.total_credit)}</TableCell>
                <TableCell className="text-right font-mono font-semibold" data-testid="ledger-closing">{formatMoney(ledger.data.closing_balance, currency)}</TableCell>
                {isMoney && <TableCell />}
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      )}
      {isMoney && accountId && <TransferDialog open={transferring} onOpenChange={setTransferring} fromId={accountId} />}
    </div>
  )
}

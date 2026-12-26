import { use, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArrowLeftRightIcon, CheckIcon } from 'lucide-react'
import { ExportMenu } from '@/components/common/export-menu'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PagePlacesCtx } from '@/components/common/page-part-context'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { sourceLabel, useAccountsQuery, useLedgerQuery } from '@/features/accounting/api'
import { accountName } from '@/features/accounting/labels'
import { AccountingHeader } from '@/features/accounting/pages/accounts-page'
import { TransferDialog } from '@/features/accounting/pages/transfer-dialog'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useI18n } from '@/i18n/use-i18n'
import { isZeroDecimal } from '@/lib/money'

const ALL = 'all'
const todayIso = () => new Date().toLocaleDateString('en-CA')
const monthStartIso = () => `${todayIso().slice(0, 8)}01`

const dayParam = (v: string | null) => (v !== null && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)

/** /accounting/ledger?account=[&from=&to=&branch=] — one account's lines with a running balance. */
export function LedgerPage() {
  const me = useAuth()
  const i18n = useI18n()
  const { t, money: formatMoney } = i18n
  const currency = me.organization?.base_currency
  const [search, setSearch] = useSearchParams()
  const accounts = useAccountsQuery()
  // On the editor's canvas no account is chosen: the first one stands in, so the table can be designed there.
  const onCanvas = use(PagePlacesCtx)?.canvas === true
  const accountId = search.get('account') ?? (onCanvas ? (accounts.data?.[0]?.id ?? null) : null)
  // ACC3b: a financial statement opens the ledger on its own period and branch.
  const [from, setFrom] = useState(() => dayParam(search.get('from')) ?? monthStartIso())
  const [to, setTo] = useState(() => dayParam(search.get('to')) ?? todayIso())
  const [branchId, setBranchId] = useState(() => me.branches.find((b) => b.id === search.get('branch'))?.id ?? ALL)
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
        description={t('accounting.ledger.description')}
        actions={accountId && (
          <>
            {isMoney && can('accounting.manage') && (
              <PageItem id="transfer">
                {(words) => <Button variant="outline" onClick={() => setTransferring(true)}><ArrowLeftRightIcon data-icon="inline-start" /> {words(t('accounting.transfer.title'))}</Button>}
              </PageItem>
            )}
            <PageItem id="export"><ExportMenu list="accountLedger" pathParams={{ account: accountId }} query={params} disabled={!ledger.data || ledger.isFetching} /></PageItem>
          </>
        )}
      />
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-end gap-3">
          <PageItem id="account">
            <Select value={accountId ?? ''} onValueChange={(v) => setSearch({ account: v }, { replace: true })}>
              <SelectTrigger className="w-64" aria-label={t('accounting.ledger.account')}><SelectValue placeholder={accounts.isPending ? t('common.loadingEllipsis') : t('accounting.chooseAccount')} /></SelectTrigger>
              <SelectContent>{(accounts.data ?? []).map((a) => <SelectItem key={a.id} value={a.id}>{a.code} {accountName(i18n, a)}</SelectItem>)}</SelectContent>
            </Select>
          </PageItem>
          <PageItem id="from">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="ledger-from">{words(t('accounting.from'))}</Label>
                <Input id="ledger-from" type="date" className="w-40" value={from} max={to} onChange={(e) => setFrom(e.target.value || from)} />
              </div>
            )}
          </PageItem>
          <PageItem id="to">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="ledger-to">{words(t('accounting.to'))}</Label>
                <Input id="ledger-to" type="date" className="w-40" value={to} min={from} onChange={(e) => setTo(e.target.value || to)} />
              </div>
            )}
          </PageItem>
          <PageItem id="branch">
            <Select value={branchId} onValueChange={setBranchId}>
              <SelectTrigger className="w-48" aria-label={t('accounting.ledger.branch')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('accounting.allBranches')}</SelectItem>
                {me.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
        </PageItems>
      </PagePart>

      <PagePart id="table">
        {!accountId ? (
          <EmptyState title={t('accounting.chooseAccount')} description={t('accounting.ledger.chooseHint')} />
        ) : ledger.isPending ? (
          <LoadingState rows={6} label={t('accounting.ledger.loading')} />
        ) : ledger.error ? (
          <ErrorState error={ledger.error} onRetry={() => ledger.refetch()} />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('accounting.ledger.of', { account: `${ledger.data.account.code} ${accountName(i18n, ledger.data.account)}` })}>
              {currency && <caption className="sr-only">{t('accounting.amountsIn', { currency })}</caption>}
              <TableHeader>
                <TableRow>
                  <TableHead column="date">{t('accounting.col.date')}</TableHead>
                  <TableHead column="journal">{t('accounting.col.journal')}</TableHead>
                  <TableHead column="details" className="hidden md:table-cell">{t('accounting.col.details')}</TableHead>
                  <TableHead column="debit" className="text-right">{t('accounting.col.debit')}</TableHead>
                  <TableHead column="credit" className="text-right">{t('accounting.col.credit')}</TableHead>
                  <TableHead column="balance" className="text-right">{t('accounting.col.balance')}</TableHead>
                  {isMoney && <TableHead column="reconciled" className="text-center">{t('accounting.ledger.reconciled')}</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow className="bg-muted/40">
                  <TableCell colSpan={5} columns={['date', 'journal', 'details', 'debit', 'credit']} className="font-medium">{t('accounting.ledger.opening')}</TableCell>
                  <TableCell column="balance" className="text-right font-mono font-medium" data-testid="ledger-opening">{formatMoney(ledger.data.opening_balance)}</TableCell>
                  {isMoney && <TableCell column="reconciled" />}
                </TableRow>
                {ledger.data.lines.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell column="date" className="text-sm whitespace-nowrap">{l.date}</TableCell>
                    <TableCell column="journal" className="font-mono text-sm"><Link to={`/accounting/journals/${l.journal.id}`} className="underline underline-offset-4">{l.journal.number}</Link></TableCell>
                    <TableCell column="details" className="hidden text-sm md:table-cell">
                      {l.description || l.memo || '—'}
                      {l.source && <div className="text-xs text-muted-foreground">{sourceLabel(l.source.type)} {l.source.number}</div>}
                    </TableCell>
                    <TableCell column="debit" className="text-right font-mono">{isZeroDecimal(l.debit) ? '' : formatMoney(l.debit)}</TableCell>
                    <TableCell column="credit" className="text-right font-mono">{isZeroDecimal(l.credit) ? '' : formatMoney(l.credit)}</TableCell>
                    <TableCell column="balance" className="text-right font-mono">{formatMoney(l.balance)}</TableCell>
                    {isMoney && (
                      <TableCell column="reconciled" className="text-center" data-testid={`reconciled-${l.id}`}>
                        {l.reconciled && <><CheckIcon className="inline size-4 text-success-soft-foreground" aria-hidden /><span className="sr-only">{t('accounting.ledger.reconciled')}</span></>}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
                {ledger.data.lines.length === 0 && (
                  <TableRow><TableCell colSpan={6 + extra} className="text-center text-sm text-muted-foreground">{t('accounting.ledger.empty')}</TableCell></TableRow>
                )}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={3} columns={['date', 'journal', 'details']} className="font-semibold">{t('accounting.ledger.closing')}</TableCell>
                  <TableCell column="debit" className="text-right font-mono" data-testid="ledger-total-debit">{formatMoney(ledger.data.total_debit)}</TableCell>
                  <TableCell column="credit" className="text-right font-mono" data-testid="ledger-total-credit">{formatMoney(ledger.data.total_credit)}</TableCell>
                  <TableCell column="balance" className="text-right font-mono font-semibold" data-testid="ledger-closing">{formatMoney(ledger.data.closing_balance, currency)}</TableCell>
                  {isMoney && <TableCell column="reconciled" />}
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        )}
      </PagePart>
      {isMoney && accountId && <TransferDialog open={transferring} onOpenChange={setTransferring} fromId={accountId} />}
    </div>
  )
}

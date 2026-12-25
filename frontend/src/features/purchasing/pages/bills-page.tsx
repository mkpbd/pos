import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { WalletIcon, XIcon } from 'lucide-react'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { PURCHASING_TABS } from '@/features/inventory/sections'
import { OverdueBadge } from '@/features/purchasing/components/bill-allocations'
import { SupplierSelect } from '@/features/purchasing/components/supplier-select'
import { BILL_STATUS, billStatusLabel, BILLS_VIEWS, billKey, billLabel, billPath, billsQuery, debitLabel, prefillFromBills, useSupplierBillsQuery, type BillsView, type SupplierBill } from '@/features/purchasing/bills'
import { RecordPaymentDialog, type PaymentPrefill } from '@/features/purchasing/pages/payment-pages'
import { useI18n } from '@/i18n/use-i18n'
import { compareDecimal } from '@/lib/money'

const ALL = '__all__'

/** /purchasing/bills — supplier bills by due date; pay several of one supplier at once (SC4a). */
export function BillsPage() {
  const me = useAuth()
  const can = useCan()
  const { t, money: formatMoney } = useI18n()
  const canPay = can('purchases.pay')
  const currency = me.organization?.base_currency
  const [params, setParams] = useSearchParams()
  const requested = params.get('view') as BillsView | null
  const view: BillsView = BILLS_VIEWS.some((v) => v.value === requested) ? (requested as BillsView) : 'open'
  const supplierId = params.get('supplier_id') ?? ''
  const branchId = params.get('branch_id') ?? ''
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [paying, setPaying] = useState<{ supplierId: string; prefill: PaymentPrefill } | null>(null)
  const query = billsQuery(view, supplierId, branchId)
  const { data, error, isPending, refetch } = useSupplierBillsQuery({ ...query, page })

  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
    setPage(1)
    setSelected(new Set())
  }

  const rows = data?.items ?? []
  const payable = (b: SupplierBill) => canPay && b.status !== 'paid' && compareDecimal(b.open, '0') > 0
  const chosen = rows.filter((b) => selected.has(billKey(b)) && payable(b))
  const suppliers = new Set(chosen.map((b) => b.supplier?.id))
  const oneSupplier = chosen.length > 0 && suppliers.size === 1 && !suppliers.has(undefined)

  const toggle = (bill: SupplierBill, on: boolean) => {
    const next = new Set(selected)
    if (on) next.add(billKey(bill))
    else next.delete(billKey(bill))
    setSelected(next)
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('purchasing.title')}
        description={t('purchasing.bills.description')}
        actions={<PageItem id="export"><ExportMenu list="supplierBills" title={t('purchasing.export.supplierBills')} query={query} disabled={!data?.items.length} /></PageItem>}
      />
      <SectionTabs tabs={PURCHASING_TABS} label={t('purchasing.sections')} />
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-end gap-3">
          <PageItem id="view">
            <Tabs value={view} onValueChange={(v) => update('view', v === 'open' ? '' : v)}>
              <TabsList aria-label={t('purchasing.bills.which')}>
                {BILLS_VIEWS.map((v) => <TabsTrigger key={v.value} value={v.value}>{t(`purchasing.bills.view.${v.value}`)}</TabsTrigger>)}
              </TabsList>
            </Tabs>
          </PageItem>
          <PageItem id="supplier">
            <div className="flex w-64 items-center gap-1">
              <SupplierSelect value={supplierId || null} onChange={(id) => update('supplier_id', id)} />
              {supplierId && <Button variant="ghost" size="icon-sm" aria-label={t('purchasing.allSuppliers')} onClick={() => update('supplier_id', '')}><XIcon /></Button>}
            </div>
          </PageItem>
          {me.branches.length > 1 && (
            <PageItem id="branch">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="bills-branch" className="sr-only">{t('purchasing.branch')}</Label>
                <Select value={branchId || ALL} onValueChange={(v) => update('branch_id', v === ALL ? '' : v)}>
                  <SelectTrigger id="bills-branch" className="w-48" aria-label={t('purchasing.branch')}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>{t('purchasing.allBranches')}</SelectItem>
                    {me.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </PageItem>
          )}
        </PageItems>
      </PagePart>
      <PagePart id="table">
        {canPay && chosen.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-md border bg-muted/40 p-3 text-sm" role="status">
            <span>{t('purchasing.bills.selected', { count: chosen.length, amount: formatMoney(prefillFromBills(chosen).amount, currency) })}</span>
            {oneSupplier ? (
              <Button size="sm" onClick={() => setPaying({ supplierId: chosen[0]?.supplier?.id as string, prefill: prefillFromBills(chosen) })}>
                <WalletIcon data-icon="inline-start" /> {t('purchasing.bills.paySelected')}
              </Button>
            ) : (
              <span className="text-destructive">{t('purchasing.bills.oneSupplier')}</span>
            )}
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>{t('purchasing.clear')}</Button>
          </div>
        )}
        {isPending ? (
          <LoadingState rows={4} label={t('purchasing.bills.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title={view === 'paid' ? t('purchasing.bills.emptyPaid') : view === 'overdue' ? t('purchasing.bills.emptyOverdue') : t('purchasing.bills.emptyOpen')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    {canPay && <TableHead column="select" className="w-8"><span className="sr-only">{t('purchasing.bills.select')}</span></TableHead>}
                    <TableHead column="supplier">{t('purchasing.col.supplier')}</TableHead>
                    <TableHead column="bill">{t('purchasing.bills.bill')}</TableHead>
                    <TableHead column="date" className="hidden md:table-cell">{t('purchasing.col.date')}</TableHead>
                    <TableHead column="due_date">{t('purchasing.bills.dueDate')}</TableHead>
                    <TableHead column="days_overdue" className="hidden sm:table-cell">{t('purchasing.bills.daysOverdue')}</TableHead>
                    <TableHead column="amount" className="hidden text-right lg:table-cell">{t('purchasing.col.amount')}</TableHead>
                    <TableHead column="paid" className="hidden text-right lg:table-cell">{t('purchasing.bills.paid')}</TableHead>
                    <TableHead column="open" className="text-right">{t('purchasing.bills.open')}</TableHead>
                    <TableHead column="status">{t('purchasing.col.status')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((b) => {
                    const key = billKey(b)
                    const path = billPath(b)
                    const label = billLabel(b)
                    return (
                      <TableRow key={key}>
                        {canPay && (
                          <TableCell column="select">
                            {payable(b) && <Checkbox aria-label={t('purchasing.bills.selectBill', { label })} checked={selected.has(key)} onCheckedChange={(c) => toggle(b, c === true)} />}
                          </TableCell>
                        )}
                        <TableCell column="supplier" className="text-sm">{b.supplier ? <Link to={`/suppliers/${b.supplier.id}?tab=bills`} className="hover:underline">{b.supplier.name}</Link> : '—'}</TableCell>
                        <TableCell column="bill" className="text-sm">
                          {path ? <Link to={path} className="font-mono hover:underline">{label}</Link> : <span className="font-mono">{label}</span>}
                          {b.number && <div className="text-xs text-muted-foreground">{debitLabel(b.type)}</div>}
                        </TableCell>
                        <TableCell column="date" className="hidden text-sm md:table-cell">{b.date}</TableCell>
                        <TableCell column="due_date" className="text-sm">{b.due_date ?? '—'}</TableCell>
                        <TableCell column="days_overdue" className="hidden sm:table-cell">{b.status === 'paid' ? '—' : (b.days_overdue ?? 0) > 0 ? <OverdueBadge days={b.days_overdue} /> : <span className="text-sm text-muted-foreground">{t('purchasing.bills.notDue')}</span>}</TableCell>
                        <TableCell column="amount" className="hidden text-right font-mono text-sm lg:table-cell">{formatMoney(b.amount)}</TableCell>
                        <TableCell column="paid" className="hidden text-right font-mono text-sm lg:table-cell">{formatMoney(b.paid)}</TableCell>
                        <TableCell column="open" className="text-right font-mono text-sm">{formatMoney(b.open)}</TableCell>
                        <TableCell column="status"><Badge variant={BILL_STATUS[b.status].variant}>{billStatusLabel(b.status)}</Badge></TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>
      {canPay && <RecordPaymentDialog open={paying !== null} onOpenChange={(o) => { if (!o) setPaying(null) }} supplierId={paying?.supplierId} prefill={paying?.prefill} />}
    </div>
  )
}

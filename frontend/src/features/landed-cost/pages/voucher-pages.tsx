import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { ArrowLeftIcon, PlusIcon } from 'lucide-react'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { PURCHASING_TABS } from '@/features/inventory/sections'
import { Field } from '@/features/procurement/components/shared'
import { formatDateTime } from '@/features/web-orders/orders'
import { LANDED_COST_PERMISSIONS, useVoucherQuery, useVouchersQuery, VOUCHER_STATUS, type LandedCostVoucher, type VoucherStatus } from '@/features/landed-cost/api'
import { allocationLabel, chargeTypeLabel } from '@/features/landed-cost/allocation'
import { VoucherAllocationTable } from '@/features/landed-cost/components/voucher-allocation-table'
import { VoucherForm } from '@/features/landed-cost/components/voucher-form'
import { enumLabel } from '@/i18n/labels'
import { useI18n } from '@/i18n/use-i18n'
import type { AdminTranslate } from '@/i18n/types'
import { useDebouncedValue } from '@/lib/use-debounced-value'

type Tab = VoucherStatus | 'all'
const TABS: Tab[] = ['all', 'draft', 'posted']
const statusLabel = (t: AdminTranslate, status: string) => enumLabel(t, 'landedCost.status', status, VOUCHER_STATUS[status as VoucherStatus]?.label ?? status)
const tabLabel = (t: AdminTranslate, tab: Tab) => (tab === 'all' ? t('landedCost.tab.all') : statusLabel(t, tab))

/** /purchasing/landed-costs — landed cost vouchers (freight / duty bills that arrive after the goods). */
export function VouchersPage() {
  const can = useCan()
  const { t, money } = useI18n()
  const [params, setParams] = useSearchParams()
  const tab = (TABS as string[]).includes(params.get('status') ?? '') ? (params.get('status') as Tab) : 'all'
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim())
  const query = { status: tab === 'all' ? undefined : tab, search: term || undefined }
  const { data, error, isPending, refetch } = useVouchersQuery({ ...query, page })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('purchasing.title')}
        description={t('landedCost.description')}
        actions={
          <>
            <PageItem id="export"><ExportMenu list="landedCostVouchers" title={t('landedCost.export')} query={query} disabled={!data?.items.length} /></PageItem>
            {can(LANDED_COST_PERMISSIONS.manage) && <PageItem id="create">{(words) => <Button asChild><Link to="/purchasing/landed-costs/new"><PlusIcon data-icon="inline-start" /> {words(t('landedCost.new'))}</Link></Button>}</PageItem>}
          </>
        }
      />
      <SectionTabs tabs={PURCHASING_TABS} label={t('purchasing.sections')} />
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-center justify-between gap-3">
          <PageItem id="status">
            <Tabs value={tab} onValueChange={(v) => { setParams(v === 'all' ? {} : { status: v }, { replace: true }); setPage(1) }}>
              <TabsList aria-label={t('landedCost.statusTabs')}>
                {TABS.map((tab) => <TabsTrigger key={tab} value={tab}>{tabLabel(t, tab)}</TabsTrigger>)}
              </TabsList>
            </Tabs>
          </PageItem>
          <PageItem id="search">
            {(words) => <Input aria-label={words(t('landedCost.search'))} placeholder={words(t('landedCost.searchPlaceholder'))} className="w-full sm:max-w-xs" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />}
          </PageItem>
        </PageItems>
      </PagePart>
      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={5} label={t('landedCost.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={tab !== 'all' || term ? t('landedCost.emptyMatch') : t('landedCost.empty')} description={tab === 'all' && !term ? t('landedCost.emptyDescription') : undefined} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={t('landedCost.table')}>
                <TableHeader>
                  <TableRow>
                    <TableHead column="number">{t('landedCost.col.number')}</TableHead>
                    <TableHead column="billed_by">{t('landedCost.col.billedBy')}</TableHead>
                    <TableHead column="date" className="hidden sm:table-cell">{t('landedCost.col.date')}</TableHead>
                    <TableHead column="bill_no" className="hidden md:table-cell">{t('landedCost.col.billNo')}</TableHead>
                    <TableHead column="receipts" className="hidden md:table-cell">{t('landedCost.col.receipts')}</TableHead>
                    <TableHead column="total" className="text-right">{t('landedCost.col.total')}</TableHead>
                    <TableHead column="status">{t('landedCost.col.status')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((v) => (
                    <TableRow key={v.id}>
                      <TableCell column="number"><Link to={`/purchasing/landed-costs/${v.id}`} className="font-mono text-sm underline-offset-4 hover:underline">{v.number}</Link></TableCell>
                      <TableCell column="billed_by" className="text-sm">{v.charge_supplier?.name ?? '—'}</TableCell>
                      <TableCell column="date" className="hidden text-sm sm:table-cell">{v.voucher_date}</TableCell>
                      <TableCell column="bill_no" className="hidden font-mono text-sm md:table-cell">{v.reference ?? '—'}</TableCell>
                      <TableCell column="receipts" className="hidden font-mono text-xs md:table-cell">{v.receipt_numbers?.length ? v.receipt_numbers.join(', ') : (v.receipt_count ?? '—')}</TableCell>
                      <TableCell column="total" className="text-right font-mono">{money(v.total, v.currency)}</TableCell>
                      <TableCell column="status"><Badge variant={VOUCHER_STATUS[v.status]?.variant ?? 'outline'}>{statusLabel(t, v.status)}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>
    </div>
  )
}

function VoucherView({ voucher }: { voucher: LandedCostVoucher }) {
  const me = useAuth()
  const { t, money: formatMoney } = useI18n()
  const timeZone = me.organization?.timezone
  const status = { label: statusLabel(t, voucher.status), variant: VOUCHER_STATUS[voucher.status]?.variant ?? ('outline' as const) }
  const posted = voucher.status === 'posted'

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label={t('landedCost.back')}><Link to="/purchasing/landed-costs"><ArrowLeftIcon /></Link></Button>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">{voucher.number}</h1>
        <Badge variant={status.variant}>{status.label}</Badge>
      </div>
      <Card>
        <CardContent className="pt-6">
          <dl className="grid gap-3 text-sm sm:grid-cols-4">
            <Field label={t('landedCost.field.billedBy')}>{voucher.charge_supplier?.name ?? '—'}</Field>
            <Field label={t('landedCost.field.voucherDate')}>{voucher.voucher_date}</Field>
            <Field label={t('landedCost.field.supplierBillNo')}>{voucher.reference ?? '—'}</Field>
            <Field label={t('landedCost.field.branch')}>{voucher.branch?.name ?? '—'}</Field>
            <Field label={t('landedCost.field.charges')}>{formatMoney(voucher.charges_total, voucher.currency)}</Field>
            <Field label={t('landedCost.field.tax')}>{formatMoney(voucher.tax_total)}</Field>
            <Field label={t('landedCost.field.payable')}>{formatMoney(voucher.total, voucher.currency)}</Field>
            {posted && <Field label={t('landedCost.field.posted')}>{voucher.posted_at ? formatDateTime(voucher.posted_at, timeZone) : '—'}{voucher.posted_by?.name && ` · ${voucher.posted_by.name}`}</Field>}
            {voucher.notes && <Field label={t('landedCost.field.notes')} className="sm:col-span-4">{voucher.notes}</Field>}
          </dl>
        </CardContent>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>{t('landedCost.charges.title')}</CardTitle></CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={t('landedCost.charges.table')}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('landedCost.charges.charge')}</TableHead>
                    <TableHead className="hidden sm:table-cell">{t('landedCost.charges.allocation')}</TableHead>
                    <TableHead className="text-right">{t('landedCost.charges.amount')}</TableHead>
                    <TableHead className="text-right">{t('landedCost.charges.tax')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(voucher.charges ?? []).map((c) => (
                    <TableRow key={c.id}>
                      <TableCell>
                        <div className="font-medium">{chargeTypeLabel(c.type)}</div>
                        {c.description && <div className="text-xs text-muted-foreground">{c.description}</div>}
                      </TableCell>
                      <TableCell className="hidden text-sm sm:table-cell">{allocationLabel(c.allocation)}</TableCell>
                      <TableCell className="text-right font-mono">{formatMoney(c.amount)}</TableCell>
                      <TableCell className="text-right font-mono">{formatMoney(c.tax_amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>{t('landedCost.receipts.title')}</CardTitle></CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y text-sm" aria-label={t('landedCost.receipts.list')}>
              {(voucher.receipts ?? []).map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                  <Link to={`/purchasing/receipts/${r.id}`} className="font-mono underline-offset-4 hover:underline">{r.number}</Link>
                  <span className="text-muted-foreground">{r.supplier?.name}{r.invoice_date && ` · ${r.invoice_date}`}</span>
                  {(r.landed_total ?? r.subtotal) && <span className="ml-auto font-mono">{formatMoney(r.landed_total ?? r.subtotal, voucher.currency)}</span>}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
      <section aria-labelledby="allocation-heading" className="flex flex-col gap-3">
        <h2 id="allocation-heading" className="text-lg font-semibold">{posted ? t('landedCost.allocation.title') : t('landedCost.allocation.preview')}</h2>
        {posted ? (
          <>
            <VoucherAllocationTable lines={voucher.allocations ?? []} currency={voucher.currency} label={t('landedCost.allocation.posted')} />
            {voucher.expense && <p className="text-sm text-muted-foreground">{t('landedCost.allocation.expenseNote', { number: voucher.expense.number ?? '', date: voucher.voucher_date })}</p>}
          </>
        ) : (
          <>
            <VoucherAllocationTable lines={voucher.allocations ?? []} currency={voucher.currency} label={t('landedCost.allocation.preview')} />
            <p className="text-sm text-muted-foreground">{t('landedCost.allocation.previewNote')}</p>
          </>
        )}
      </section>
    </div>
  )
}

/** /purchasing/landed-costs/new and /purchasing/landed-costs/:voucherId */
export function VoucherPage() {
  const { voucherId } = useParams()
  const can = useCan()
  const { t } = useI18n()
  const { data, error, isPending, refetch } = useVoucherQuery(voucherId)

  if (!voucherId) return <VoucherForm key="new" />
  if (isPending) return <LoadingState rows={6} label={t('landedCost.loadingVoucher')} />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />

  return data.status === 'draft' && can(LANDED_COST_PERMISSIONS.manage) ? <VoucherForm key={data.id} voucher={data} /> : <VoucherView voucher={data} />
}

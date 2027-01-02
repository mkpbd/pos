import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeftIcon, BanIcon, BanknoteIcon, PercentIcon, PrinterIcon, ReceiptTextIcon, SendIcon, TrendingUpIcon, Undo2Icon, WalletIcon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { InDesignOrder, PageFields, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { useItemWords } from '@/components/common/page-part-context'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import { lineLabel, salesListQuery, useCancelSaleMutation, useSaleQuery, useSalesQuery, useSalesSummaryQuery, type SaleExchange, type SaleStatus } from '@/features/sales/api'
import { ReceiptDialog } from '@/features/sales/components/receipt-dialog'
import { ReceiptDeliveriesCard } from '@/features/sales/components/receipt-deliveries-card'
import { SendReceiptDialog } from '@/features/sales/components/send-receipt-dialog'
import { LinePrice, LinePromotion, SaleOffersCard } from '@/features/sales/components/sale-pricing'
import { localPaymentRowLabel } from '@/features/sales/payment-label'
import { RETURN_STATUS, returnableQuantity } from '@/features/returns/status'
import { errorMessage } from '@/i18n/api-errors'
import { methodLabel, walletLabel } from '@/i18n/labels'
import { useI18n } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'
import { addDecimal, isZeroDecimal, trimDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { pageFrom, useBackTo, useListState, useUrlFilters } from '@/lib/use-url-filters'

const todayIso = () => new Date().toLocaleDateString('en-CA')

function SummaryCards({ date }: { date: string }) {
  const { t, money, locale } = useI18n()
  const { data, error, isPending, refetch } = useSalesSummaryQuery({ date })
  if (isPending) return <LoadingState rows={2} label={t('sales.summary.loading')} />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />

  const c = data.currency
  const cards = [
    { id: 'sales', label: t('sales.summary.sales'), icon: ReceiptTextIcon, value: String(data.sales_count), sub: t('sales.summary.average', { amount: money(data.average_sale, c) }) },
    { id: 'revenue', label: t('sales.summary.revenue'), icon: BanknoteIcon, value: money(data.total, c), sub: t('sales.summary.netTax', { net: money(data.net_sales), tax: money(data.tax) }) },
    ...(data.gross_profit !== null ? [{ id: 'gross_profit', label: t('sales.summary.grossProfit'), icon: TrendingUpIcon, value: money(data.gross_profit, c), sub: t('sales.summary.cost', { amount: money(data.cost) }) }] : []),
    { id: 'discounts', label: t('sales.summary.discounts'), icon: PercentIcon, value: money(data.discounts, c), sub: t('sales.summary.cancelled', { count: String(data.cancelled_count), amount: money(data.cancelled_total) }) },
    { id: 'due', label: t('sales.summary.due'), icon: WalletIcon, value: money(data.due, c), sub: t('sales.summary.paid', { amount: money(data.paid) }) },
  ]

  return (
    <div className="flex flex-col gap-3">
      <PageItems className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {cards.map((card) => (
          <PageItem key={card.id} id={card.id}>
            {(words) => (
              <Card size="sm">
                <CardContent className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <CardTitle className="mb-2">{words(card.label)}</CardTitle>
                    <div className="font-mono text-xl font-bold text-primary">{card.value}</div>
                    <div className="text-xs text-muted-foreground">{card.sub}</div>
                  </div>
                  <span className="hidden size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground sm:flex">
                    <card.icon className="size-5" aria-hidden />
                  </span>
                </CardContent>
              </Card>
            )}
          </PageItem>
        ))}
      </PageItems>
      <PageItem id="by_method">
        <div className="flex flex-wrap gap-2 text-sm" aria-label={t('sales.summary.byMethod')}>
          {data.payments.map((p) => (
            <Badge key={p.method} variant="outline" className="font-normal">{locale === 'en' ? p.label : methodLabel(t, p.method)}: <span className="font-mono">{money(p.amount, c)}</span></Badge>
          ))}
          {/* WAL1: the wallets mobile banking came through (only those used). */}
          {(data.wallets ?? []).filter((w) => !isZeroDecimal(w.amount)).map((w) => (
            <Badge key={w.wallet} variant="secondary" className="font-normal">{walletLabel(t, w.wallet, w.label)}: <span className="font-mono">{money(w.amount, c)}</span></Badge>
          ))}
        </div>
      </PageItem>
    </div>
  )
}

export function SalesPage() {
  const can = useCan()
  const { t, money, time } = useI18n()
  // PS-02: day, search, status and page live in the URL, so Back from a sale keeps them.
  const [params, setFilters] = useUrlFilters({ date: todayIso(), search: '', status: 'all', page: '1' })
  const { date, search } = params
  const status = params.status as SaleStatus | 'all'
  const page = pageFrom(params.page)
  const setPage = (next: number) => setFilters({ page: String(next) })
  const listState = useListState()
  const term = useDebouncedValue(search.trim())
  const filters = { search: term || undefined, status: status === 'all' ? undefined : status, from: date, to: date }
  const { data, error, isPending, refetch } = useSalesQuery({ page, ...filters })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('sales.title')} description={t('sales.description')} actions={
          <>
            <PageItem id="export"><ExportMenu list="sales" title={t('sales.export')} query={salesListQuery(filters)} disabled={!data?.items.length} /></PageItem>
            {can('pos.sell') && <PageItem id="open_pos">{(words) => <Button asChild><Link to="/pos">{words(t('sales.openPos'))}</Link></Button>}</PageItem>}
          </>
        }
      />
      <PagePart id="day">
        <div className="flex flex-wrap items-end gap-3">
          <PageItem id="day">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sales-date">{words(t('sales.day'))}</Label>
                <Input id="sales-date" type="date" className="w-44" value={date} max={todayIso()} onChange={(e) => setFilters({ date: e.target.value || todayIso(), page: '1' })} />
              </div>
            )}
          </PageItem>
        </div>
      </PagePart>
      <PagePart id="summary">{can('sales.view') && <SummaryCards date={date} />}</PagePart>

      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-center gap-3">
          <PageItem id="search">
            {(words) => <Input aria-label={words(t('sales.search'))} placeholder={words(t('sales.searchPlaceholder'))} className="max-w-xs" value={search} onChange={(e) => setFilters({ search: e.target.value, page: '1' })} />}
          </PageItem>
          <PageItem id="status">
            <Select value={status} onValueChange={(v) => setFilters({ status: v, page: '1' })}>
              <SelectTrigger className="w-40" aria-label={t('sales.filterStatus')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('sales.filter.all')}</SelectItem>
                <SelectItem value="completed">{t('sales.status.completed')}</SelectItem>
                <SelectItem value="cancelled">{t('sales.status.cancelled')}</SelectItem>
              </SelectContent>
            </Select>
          </PageItem>
        </PageItems>
      </PagePart>

      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={5} label={t('sales.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={t('sales.empty')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="invoice">{t('sales.col.invoice')}</TableHead>
                    <TableHead column="time">{t('sales.col.time')}</TableHead>
                    <TableHead column="customer" className="hidden md:table-cell">{t('sales.col.customer')}</TableHead>
                    <TableHead column="cashier" className="hidden lg:table-cell">{t('sales.col.cashier')}</TableHead>
                    <TableHead column="total" className="text-right">{t('sales.col.total')}</TableHead>
                    <TableHead column="due" className="hidden text-right sm:table-cell">{t('sales.col.due')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell column="invoice">
                        <Link to={`/sales/${s.id}`} state={listState} className="font-mono text-sm underline-offset-4 hover:underline">{s.number}</Link>
                        {s.status === 'cancelled' && <Badge variant="destructive" className="ml-2">{t('sales.status.cancelled')}</Badge>}
                        {s.is_exchange && <Badge variant="info" className="ml-2">{t('sales.exchange')}</Badge>}
                      </TableCell>
                      <TableCell column="time" className="text-sm">{time(s.sold_at)}</TableCell>
                      <TableCell column="customer" className="hidden text-sm md:table-cell">{s.customer?.name ?? t('sales.walkIn')}</TableCell>
                      <TableCell column="cashier" className="hidden text-sm lg:table-cell">{s.cashier?.name ?? '—'}</TableCell>
                      <TableCell column="total" className="text-right font-mono">{money(s.total, s.currency)}</TableCell>
                      <TableCell column="due" className="hidden text-right font-mono sm:table-cell">{isZeroDecimal(s.due_total) ? '—' : money(s.due_total)}</TableCell>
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

/** POS1c: the return that paid this sale in an exchange at the till, and the invoice it came from. */
function ExchangeCard({ exchange, currency, canViewReturns, canCancel }: { exchange: SaleExchange; currency: string; canViewReturns: boolean; canCancel: boolean }) {
  const { t, money } = useI18n()
  const words = useItemWords()
  return (
    <Card role="region" aria-label={words('heading', t('sales.exchangeCard.title'))}>
      <CardHead title={t('sales.exchangeCard.title')} />
      <CardContent className="flex flex-col gap-3 text-sm">
        <PageItem id="text">
          <p>
            {rich(t('sales.exchangeCard.text'), {
              sale: <Link to={`/sales/${exchange.original_sale_id}`} className="font-mono underline underline-offset-4">{exchange.original_sale_number}</Link>,
              return: canViewReturns
                ? <Link to={`/returns/${exchange.return_id}`} className="font-mono underline underline-offset-4">{exchange.return_number}</Link>
                : <span className="font-mono">{exchange.return_number}</span>,
            })}
          </p>
        </PageItem>
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
          {exchange.lines.map((l, i) => (
            <div key={i} className="contents">
              <dt className="min-w-0 text-muted-foreground">{lineLabel(l)} × {trimDecimal(l.quantity)}</dt>
              <dd className="text-right font-mono">−{money(l.line_total)}</dd>
            </div>
          ))}
          <InDesignOrder>
            <PageItem id="value">
              {(words) => (
                <>
                  <dt className="font-medium">{words(t('sales.exchangeCard.value'))}</dt>
                  <dd className="text-right font-mono font-medium" data-testid="exchange-value">{money(exchange.value, currency)}</dd>
                </>
              )}
            </PageItem>
            <PageItem id="applied">
              {(words) => (
                <>
                  <dt className="text-muted-foreground">{words(t('sales.exchangeCard.applied'))}</dt>
                  <dd className="text-right font-mono" data-testid="exchange-applied">{money(exchange.applied, currency)}</dd>
                </>
              )}
            </PageItem>
          </InDesignOrder>
        </dl>
        {canCancel && <PageItem id="no_cancel">{(words) => <p className="text-muted-foreground">{words(t('sales.exchangeCard.noCancel'))}</p>}</PageItem>}
      </CardContent>
    </Card>
  )
}

export function SalePage() {
  const { saleId } = useParams()
  const can = useCan()
  const i18n = useI18n()
  const { t, money, date, dateTime } = i18n
  const { data: sale, error, isPending, refetch } = useSaleQuery(saleId)
  const cancel = useCancelSaleMutation()
  const backTo = useBackTo('/sales')
  const [printing, setPrinting] = useState(false)
  // POS1d: send the receipt by SMS / e-mail.
  const [sending, setSending] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')

  if (isPending) return <PagePart id="lines"><LoadingState rows={6} label={t('sales.detail.loading')} /></PagePart>
  if (error) return <PagePart id="lines"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>

  const c = sale.currency
  // POS1c: a sale paid partly by returned items cannot be cancelled (the server refuses too).
  const exchanged = !!sale.exchange || sale.payments.some((p) => p.method === 'exchange')
  // PS-03: a layaway pickup is paid with deposits; the server refuses its cancel (return the items instead).
  const paidByLayaway = sale.payments.some((p) => p.method === 'layaway')

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PagePart id="header">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <PageItem id="back"><Button asChild variant="ghost" size="icon" aria-label={t('sales.detail.back')}><Link to={backTo}><ArrowLeftIcon /></Link></Button></PageItem>
            <h1 className="font-heading text-2xl font-semibold tracking-tight">{sale.number}</h1>
            <PageItem id="status">{sale.status === 'cancelled' ? <Badge variant="destructive">{t('sales.status.cancelled')}</Badge> : <Badge variant="success">{t('sales.status.completed')}</Badge>}</PageItem>
            {exchanged && <PageItem id="exchange">{(words) => <Badge variant="info">{words(t('sales.exchange'))}</Badge>}</PageItem>}
          </div>
          <PageItems className="flex flex-wrap gap-2">
            <PageItem id="receipt">{(words) => <Button variant="outline" onClick={() => setPrinting(true)}><PrinterIcon data-icon="inline-start" /> {words(t('sales.detail.receipt'))}</Button>}</PageItem>
            {can('pos.sell') && sale.status === 'completed' && (
              <PageItem id="send_receipt">{(words) => <Button variant="outline" onClick={() => setSending(true)}><SendIcon data-icon="inline-start" /> {words(t('sales.detail.sendReceipt'))}</Button>}</PageItem>
            )}
            {can('returns.create') && sale.status === 'completed' && sale.lines.some((l) => !isZeroDecimal(returnableQuantity(l)) && !returnableQuantity(l).startsWith('-')) && (
              <PageItem id="return_items">{(words) => <Button asChild variant="outline"><Link to={`/sales/${sale.id}/return`}><Undo2Icon data-icon="inline-start" /> {words(t('sales.detail.returnItems'))}</Link></Button>}</PageItem>
            )}
            {can('sales.cancel') && sale.status === 'completed' && sale.returns.length === 0 && !exchanged && !paidByLayaway && (
              <PageItem id="cancel">{(words) => <Button variant="destructive" onClick={() => { setReason(''); setCancelling(true) }}><BanIcon data-icon="inline-start" /> {words(t('sales.detail.cancelSale'))}</Button>}</PageItem>
            )}
          </PageItems>
        </div>
      </PagePart>

      <PagePart id="details">
        <Card>
          <PageFields as={CardContent} className="grid gap-3 pt-6 text-sm sm:grid-cols-4">
            <PageItem id="sold">{(words) => <div><span className="text-muted-foreground">{words(t('sales.detail.sold'))}</span><div className="font-medium">{dateTime(sale.sold_at)}</div></div>}</PageItem>
            <PageItem id="customer">{(words) => <div><span className="text-muted-foreground">{words(t('sales.detail.customer'))}</span><div className="font-medium">{sale.customer?.name ?? t('sales.walkIn')}</div></div>}</PageItem>
            <PageItem id="cashier">{(words) => <div><span className="text-muted-foreground">{words(t('sales.detail.cashier'))}</span><div className="font-medium">{sale.cashier?.name ?? '—'}</div></div>}</PageItem>
            {sale.sold_by && <PageItem id="sold_by">{(words) => <div><span className="text-muted-foreground">{words(t('sales.detail.soldBy'))}</span><div className="font-medium">{sale.sold_by?.name ?? '—'}</div></div>}</PageItem>}
            <PageItem id="store">{(words) => <div><span className="text-muted-foreground">{words(t('sales.detail.store'))}</span><div className="font-medium">{sale.store?.name} · {sale.branch?.name}</div></div>}</PageItem>
            {sale.status === 'cancelled' && (
              <PageItem id="cancelled">
                {(words) => (
                  <div className="sm:col-span-4"><span className="text-muted-foreground">{words(t('sales.detail.cancelled'))}</span><div className="font-medium">{t('sales.detail.cancelledBy', { when: sale.cancelled_at ? dateTime(sale.cancelled_at) : '', name: sale.cancelled_by ?? '—', reason: sale.cancellation_reason ?? '' })}</div></div>
                )}
              </PageItem>
            )}
          </PageFields>
        </Card>
      </PagePart>

      <PagePart id="lines">
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead column="item">{t('sales.line.item')}</TableHead>
                <TableHead column="quantity" className="text-right">{t('sales.line.qty')}</TableHead>
                <TableHead column="price" className="text-right">{t('sales.line.price')}</TableHead>
                <TableHead column="discount" className="text-right">{t('sales.line.discount')}</TableHead>
                <TableHead column="tax" className="hidden text-right sm:table-cell">{t('sales.line.tax')}</TableHead>
                {sale.cost_total !== null && <TableHead column="unit_cost" className="hidden text-right md:table-cell">{t('sales.line.unitCost')}</TableHead>}
                <TableHead column="amount" className="text-right">{t('sales.line.amount')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sale.lines.map((l) => (
                <TableRow key={l.id}>
                  <TableCell column="item">
                    <div className="font-medium">{lineLabel(l)}</div>
                    <LinePromotion line={l} />
                    <div className="font-mono text-xs text-muted-foreground">
                      {l.sku}
                      {l.batches.map((b) => ` · ${b.batch_number} (${trimDecimal(b.quantity)}${b.expires_on ? `, ${t('sales.line.expires', { date: b.expires_on })}` : ''})`).join('')}
                      {l.serials.length > 0 && ` · ${t('sales.line.serials', { serials: l.serials.join(', ') })}`}
                    </div>
                  </TableCell>
                  <TableCell column="quantity" className="text-right">{trimDecimal(l.quantity)} {l.unit_code}</TableCell>
                  <TableCell column="price" className="text-right"><LinePrice line={l} cashierName={sale.cashier?.name ?? null} /></TableCell>
                  <TableCell column="discount" className="text-right font-mono">{isZeroDecimal(l.discount_amount) && isZeroDecimal(l.invoice_discount_share) ? '—' : `−${money(l.discount_amount)}${isZeroDecimal(l.invoice_discount_share) ? '' : ` / −${money(l.invoice_discount_share)}`}`}</TableCell>
                  <TableCell column="tax" className="hidden text-right font-mono sm:table-cell">{money(l.tax_amount)} <span className="text-xs text-muted-foreground">({trimDecimal(l.tax_rate)}%)</span></TableCell>
                  {sale.cost_total !== null && <TableCell column="unit_cost" className="hidden text-right font-mono md:table-cell">{l.unit_cost && money(l.unit_cost, undefined, 4)}</TableCell>}
                  <TableCell column="amount" className="text-right font-mono">{money(l.line_total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </PagePart>

      <PageLayout className="grid gap-6 md:grid-cols-2">
        <PagePart id="payments">
          <Card>
            <CardHead title={t('sales.payments.title')} />
            <CardContent className="flex flex-col gap-2 text-sm">
              {sale.payments.length === 0 && <p className="text-muted-foreground">{t('sales.payments.none')}</p>}
              {sale.payments.map((p) => {
                const row = localPaymentRowLabel(p, i18n)
                return (
                  <div key={p.id} className="flex justify-between gap-2" data-testid="sale-payment">
                    <span>
                      {p.kind === 'reversal' ? t('sales.payments.refunded') : ''}{row.label}{row.reference && <span className="text-muted-foreground"> · {row.reference}</span>}
                      {p.tendered && <span className="text-muted-foreground"> {t('sales.payments.tendered', { amount: money(p.tendered) })}</span>}
                    </span>
                    <span className="font-mono">{money(p.amount, c)}</span>
                  </div>
                )
              })}
            </CardContent>
          </Card>
        </PagePart>
        <PagePart id="totals">
          <Card>
            <CardHead title={t('sales.totals.title')} />
            <CardContent>
              <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
                <InDesignOrder>
                  <PageItem id="subtotal">{(words) => <><dt className="text-muted-foreground">{words(t('sales.totals.subtotal'))}</dt><dd className="text-right font-mono">{money(sale.subtotal)}</dd></>}</PageItem>
                  <PageItem id="discounts">
                    {(words) => (
                      <>
                        <dt className="text-muted-foreground">{words(t('sales.totals.discounts'))}{sale.invoice_discount?.source === 'customer_group' && t('sales.totals.customerGroup')}</dt>
                        <dd className="text-right font-mono">−{money(sale.item_discount_total)} / −{money(sale.invoice_discount_total)}</dd>
                      </>
                    )}
                  </PageItem>
                  <PageItem id="tax"><dt className="text-muted-foreground">{t(`sales.totals.tax.${sale.tax_mode}`)}</dt><dd className="text-right font-mono">{money(sale.tax_total)}</dd></PageItem>
                  <PageItem id="total">{(words) => <><dt className="font-semibold">{words(t('sales.totals.total'))}</dt><dd className="text-right font-mono font-semibold">{money(sale.total, c)}</dd></>}</PageItem>
                  {/* TM1: cash rounding. */}
                  {sale.rounding_total && !isZeroDecimal(sale.rounding_total) && (
                    <>
                      <PageItem id="rounding">{(words) => <><dt className="text-muted-foreground">{words(t('sales.totals.rounding'))}</dt><dd className="text-right font-mono">{money(sale.rounding_total)}</dd></>}</PageItem>
                      <PageItem id="payable">{(words) => <><dt className="text-muted-foreground">{words(t('sales.totals.payable'))}</dt><dd className="text-right font-mono">{money(addDecimal(sale.total, sale.rounding_total ?? '0', 2), c)}</dd></>}</PageItem>
                    </>
                  )}
                  <PageItem id="paid">{(words) => <><dt className="text-muted-foreground">{words(t('sales.totals.paid'))}</dt><dd className="text-right font-mono">{money(sale.paid_total)}</dd></>}</PageItem>
                  <PageItem id="change">{(words) => <><dt className="text-muted-foreground">{words(t('sales.totals.change'))}</dt><dd className="text-right font-mono">{money(sale.change_total)}</dd></>}</PageItem>
                  <PageItem id="due">{(words) => <><dt className="text-muted-foreground">{words(t('sales.totals.due'))}</dt><dd className="text-right font-mono">{money(sale.due_total)}</dd></>}</PageItem>
                  {!isZeroDecimal(sale.due_total) && sale.due_date && <PageItem id="pay_by">{(words) => <><dt className="text-muted-foreground">{words(t('sales.totals.payBy'))}</dt><dd className="text-right">{date(sale.due_date!)}</dd></>}</PageItem>}
                  {sale.credit_approved_by && <PageItem id="credit_approved_by">{(words) => <><dt className="text-muted-foreground">{words(t('sales.totals.creditApprovedBy'))}</dt><dd className="text-right">{sale.credit_approved_by!.name}</dd></>}</PageItem>}
                  {sale.cost_total !== null && <PageItem id="cost">{(words) => <><dt className="text-muted-foreground">{words(t('sales.totals.cost'))}</dt><dd className="text-right font-mono">{money(sale.cost_total)}</dd></>}</PageItem>}
                </InDesignOrder>
              </dl>
            </CardContent>
          </Card>
        </PagePart>
      </PageLayout>

      <PagePart id="offers"><SaleOffersCard sale={sale} /></PagePart>

      <PagePart id="deliveries"><ReceiptDeliveriesCard deliveries={sale.receipt_deliveries ?? []} /></PagePart>

      {sale.exchange && <PagePart id="exchange"><ExchangeCard exchange={sale.exchange} currency={c} canViewReturns={can('returns.view')} canCancel={can('sales.cancel') && sale.status === 'completed'} /></PagePart>}

      {sale.returns.length > 0 && (
        <PagePart id="returns">
          <Card>
            <CardHead title={t('sales.returns.title')} />
            <CardContent className="flex flex-col gap-2 text-sm">
              {sale.returns.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    {can('returns.view') ? <Link to={`/returns/${r.id}`} className="font-mono underline-offset-4 hover:underline">{r.number}</Link> : <span className="font-mono">{r.number}</span>}
                    <Badge variant={RETURN_STATUS[r.status].variant}>{t(RETURN_STATUS[r.status].label)}</Badge>
                    <span className="text-muted-foreground">{dateTime(r.requested_at)}</span>
                  </span>
                  <span className="font-mono">{money(r.total, c)}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </PagePart>
      )}

      <ReceiptDialog sale={sale} open={printing} onOpenChange={setPrinting} title={t('sales.receiptTitle', { number: sale.number })} />
      <SendReceiptDialog saleId={sale.id} customer={sale.customer ? { phone: sale.customer.phone, email: sale.customer.email ?? null } : null} open={sending} onOpenChange={setSending} />
      <Dialog open={cancelling} onOpenChange={setCancelling}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('sales.cancel.title', { number: sale.number })}</DialogTitle>
            <DialogDescription>
              {t('sales.cancel.description', { count: String(sale.lines.length), amount: money(sale.paid_total, c) })}
            </DialogDescription>
          </DialogHeader>
          <form
            id="cancel-sale-form"
            onSubmit={(e) => {
              e.preventDefault()
              if (!reason.trim()) return
              cancel.mutate({ id: sale.id, reason: reason.trim() }, {
                onSuccess: (s) => { toast.success(t('sales.cancel.done', { number: s.number })); setCancelling(false) },
                onError: (err) => toast.error(errorMessage(err)),
              })
            }}
            className="flex flex-col gap-1.5"
          >
            <Label htmlFor="cancel-reason">{t('sales.cancel.reason')}</Label>
            <Input id="cancel-reason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={255} placeholder={t('sales.cancel.placeholder')} />
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelling(false)}>{t('sales.cancel.keep')}</Button>
            <Button type="submit" form="cancel-sale-form" variant="destructive" disabled={!reason.trim() || cancel.isPending}>{t('sales.cancel.submit')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

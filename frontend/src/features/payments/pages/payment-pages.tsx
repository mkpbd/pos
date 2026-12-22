import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/features/auth/use-auth'
import { customerPaymentsListQuery, useCustomerPaymentsQuery } from '@/features/customers/api'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { PAYMENTS_TABS } from '@/features/inventory/sections'
import { PAYMENT_SOURCES, usePaymentsLedgerQuery, type PaymentDirection, type PaymentEntry } from '@/features/payments/api'
import { enumLabel, methodLabel, walletLabel } from '@/i18n/labels'
import { useI18n, useT } from '@/i18n/use-i18n'
import { MOBILE_WALLETS, MONEY_METHODS, type MobileWallet, type MoneyMethod } from '@/lib/payment-methods'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { pageFrom, useUrlFilters } from '@/lib/use-url-filters'

const ALL = 'all'
const todayIso = () => new Date().toLocaleDateString('en-CA')
const monthStartIso = () => `${todayIso().slice(0, 8)}01`

/** Where a ledger row's document lives in the SPA, if it has a page. */
function sourceLink(entry: PaymentEntry): string | null {
  if (!entry.source_id) return null
  if (entry.source_type === 'sale' || entry.source_type === 'sale_cancellation') return `/sales/${entry.source_id}`
  if (entry.source_type === 'sale_return') return `/returns/${entry.source_id}`
  if (entry.source_type === 'online_order') return `/web-orders/${entry.source_id}`
  return null
}

function DateRange({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  const t = useT()
  return (
    <div className="flex items-end gap-2">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="range-from">{t('payments.filter.from')}</Label>
        <Input id="range-from" type="date" className="w-40" value={from} max={to} onChange={(e) => onChange(e.target.value || from, to)} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="range-to">{t('payments.filter.to')}</Label>
        <Input id="range-to" type="date" className="w-40" value={to} min={from} max={todayIso()} onChange={(e) => onChange(from, e.target.value || to)} />
      </div>
    </div>
  )
}

export function PaymentsPage() {
  const me = useAuth()
  const { t, money, dateTime, locale } = useI18n()
  const currency = me.organization?.base_currency
  // PE-02: every filter lives in the URL, so Back from a session, a reload or a link keeps them.
  const [params, setFilters] = useUrlFilters({ from: monthStartIso(), to: todayIso(), method: ALL, wallet: ALL, direction: ALL, source: ALL, search: '', page: '1' })
  const { from, to, source, search } = params
  const method = params.method as MoneyMethod | typeof ALL
  const wallet = params.wallet as MobileWallet | typeof ALL
  const direction = params.direction as PaymentDirection | typeof ALL
  const page = pageFrom(params.page)
  const setPage = (next: number) => setFilters({ page: String(next) })
  const term = useDebouncedValue(search.trim())
  const filters = {
    from,
    to,
    method: method === ALL ? undefined : method,
    wallet: method === 'mobile_banking' && wallet !== ALL ? wallet : undefined,
    direction: direction === ALL ? undefined : direction,
    source_type: source === ALL ? undefined : source,
    search: term || undefined,
  }
  const { data, error, isPending, refetch } = usePaymentsLedgerQuery({ page, ...filters })
  // UX-PE-03: an empty list because of a filter (not the dates) offers a way back; the dates stay.
  const filtered = search.trim() !== '' || method !== ALL || wallet !== ALL || direction !== ALL || source !== ALL
  const clearFilters = () => setFilters({ method: ALL, wallet: ALL, direction: ALL, source: ALL, search: '', page: '1' })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('payments.title')}
        description={t('payments.ledger.description')}
        actions={<ExportMenu list="payments" query={filters} disabled={!data?.items.length} />}
      />
      <SectionTabs tabs={PAYMENTS_TABS} label={t('payments.sections')} />
      <div className="flex flex-wrap items-end gap-3">
        <DateRange from={from} to={to} onChange={(f, until) => setFilters({ from: f, to: until, page: '1' })} />
        <Select value={direction} onValueChange={(v) => setFilters({ direction: v, page: '1' })}>
          <SelectTrigger className="w-36" aria-label={t('payments.filter.direction')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('payments.direction.all')}</SelectItem>
            <SelectItem value="in">{t('payments.direction.in')}</SelectItem>
            <SelectItem value="out">{t('payments.direction.out')}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={method} onValueChange={(v) => setFilters({ method: v, page: '1' })}>
          <SelectTrigger className="w-44" aria-label={t('payments.filter.method')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('payments.filter.allMethods')}</SelectItem>
            {(Object.keys(MONEY_METHODS) as MoneyMethod[]).map((m) => <SelectItem key={m} value={m}>{methodLabel(t, m)}</SelectItem>)}
          </SelectContent>
        </Select>
        {method === 'mobile_banking' && (
          <Select value={wallet} onValueChange={(v) => setFilters({ wallet: v, page: '1' })}>
            <SelectTrigger className="w-36" aria-label={t('payments.filter.wallet')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('payments.filter.allWallets')}</SelectItem>
              {(Object.keys(MOBILE_WALLETS) as MobileWallet[]).map((w) => <SelectItem key={w} value={w}>{walletLabel(t, w)}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <Select value={source} onValueChange={(v) => setFilters({ source: v, page: '1' })}>
          <SelectTrigger className="w-48" aria-label={t('payments.filter.type')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('payments.filter.allTypes')}</SelectItem>
            {Object.entries(PAYMENT_SOURCES).map(([k, label]) => <SelectItem key={k} value={k}>{enumLabel(t, 'payments.source', k, label)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Input aria-label={t('payments.search')} placeholder={t('payments.searchPlaceholder')} className="max-w-xs" value={search} onChange={(e) => setFilters({ search: e.target.value, page: '1' })} />
      </div>

      {data?.totals && (
        <div className="grid grid-cols-3 gap-3" aria-label={t('payments.totals')}>
          {([['in', data.totals.in], ['out', data.totals.out], ['net', data.totals.net]] as const).map(([key, value]) => (
            <Card key={key} size="sm">
              <CardContent>
                <CardTitle className="mb-2">{t(`payments.total.${key}`)}</CardTitle>
                <div className="font-mono text-xl font-bold text-primary">{money(value, currency)}</div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {isPending ? (
        <LoadingState rows={6} label={t('payments.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        filtered
          ? <EmptyState title={t('purchasing.filter.noMatch')} action={<Button variant="outline" onClick={clearFilters}>{t('purchasing.filter.clear')}</Button>} />
          : <EmptyState title={t('payments.empty')} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('payments.col.date')}</TableHead>
                  <TableHead>{t('payments.col.entry')}</TableHead>
                  <TableHead>{t('payments.col.method')}</TableHead>
                  <TableHead className="hidden lg:table-cell">{t('payments.col.session')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('payments.col.by')}</TableHead>
                  <TableHead className="text-right">{t('payments.col.amount')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((e) => {
                  const link = sourceLink(e)
                  return (
                    <TableRow key={e.id}>
                      <TableCell className="text-sm whitespace-nowrap">{dateTime(e.created_at)}</TableCell>
                      <TableCell className="text-sm">
                        {locale === 'en' ? e.source_label : enumLabel(t, 'payments.source', e.source_type, e.source_label)}{' '}
                        {e.source_number && (link ? <Link to={link} className="font-mono text-xs underline-offset-4 hover:underline">{e.source_number}</Link> : <span className="font-mono text-xs text-muted-foreground">{e.source_number}</span>)}
                        {(e.reference || e.description) && <div className="text-xs text-muted-foreground">{[e.reference, e.description].filter(Boolean).join(' · ')}</div>}
                      </TableCell>
                      <TableCell className="text-sm">{locale === 'en' ? e.method_label : methodLabel(t, e.method)}{e.wallet && <span className="text-muted-foreground"> · {walletLabel(t, e.wallet, e.wallet_label)}</span>}</TableCell>
                      <TableCell className="hidden lg:table-cell">
                        {e.session ? <Link to={`/cash-registers/sessions/${e.session.id}`} className="font-mono text-xs underline-offset-4 hover:underline">{e.session.number}</Link> : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                      <TableCell className="hidden text-sm md:table-cell">{e.created_by?.name ?? '—'}</TableCell>
                      <TableCell className="text-right">
                        <Badge variant={e.direction === 'in' ? 'success' : 'destructive'} className="font-mono">
                          {e.direction === 'in' ? '+' : '−'}{money(e.amount)}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          <PaginationBar pagination={data.pagination} onPageChange={setPage} />
        </>
      )}
    </div>
  )
}

export function CustomerPaymentsPage() {
  const { t, money, dateTime, locale } = useI18n()
  // PE-02: search and page live in the URL.
  const [params, setFilters] = useUrlFilters({ search: '', page: '1' })
  const { search } = params
  const page = pageFrom(params.page)
  const setPage = (next: number) => setFilters({ page: String(next) })
  const term = useDebouncedValue(search.trim())
  const filters = { search: term || undefined }
  const { data, error, isPending, refetch } = useCustomerPaymentsQuery({ page, ...filters })
  const filtered = search.trim() !== ''

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('payments.title')}
        description={t('payments.customers.description')}
        actions={<ExportMenu list="customerPayments" query={customerPaymentsListQuery(filters)} disabled={!data?.items.length} />}
      />
      <SectionTabs tabs={PAYMENTS_TABS} label={t('payments.sections')} />
      <Input aria-label={t('payments.customers.search')} placeholder={t('payments.customers.searchPlaceholder')} className="max-w-xs" value={search} onChange={(e) => setFilters({ search: e.target.value, page: '1' })} />

      {isPending ? (
        <LoadingState rows={5} label={t('payments.customers.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        filtered
          ? <EmptyState title={t('purchasing.filter.noMatch')} action={<Button variant="outline" onClick={() => setFilters({ search: '', page: '1' })}>{t('purchasing.filter.clear')}</Button>} />
          : <EmptyState title={t('payments.customers.empty')} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('payments.col.receipt')}</TableHead>
                  <TableHead>{t('payments.col.date')}</TableHead>
                  <TableHead>{t('payments.col.customer')}</TableHead>
                  <TableHead>{t('payments.col.method')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('payments.col.by')}</TableHead>
                  <TableHead className="text-right">{t('payments.col.amount')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-mono text-sm">{p.number}</TableCell>
                    <TableCell className="text-sm whitespace-nowrap">{dateTime(p.created_at)}</TableCell>
                    <TableCell className="text-sm">{p.customer?.name ?? '—'} <span className="font-mono text-xs text-muted-foreground">{p.customer?.code}</span></TableCell>
                    <TableCell className="text-sm">{locale === 'en' ? p.method_label : methodLabel(t, p.method)}{p.wallet && <span className="text-muted-foreground"> · {walletLabel(t, p.wallet, p.wallet_label)}</span>}{p.reference && <div className="text-xs text-muted-foreground">{p.reference}</div>}</TableCell>
                    <TableCell className="hidden text-sm md:table-cell">{p.created_by?.name ?? '—'}</TableCell>
                    <TableCell className="text-right font-mono">{money(p.amount, p.currency)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <PaginationBar pagination={data.pagination} onPageChange={setPage} />
        </>
      )}
    </div>
  )
}

import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { CalendarClockIcon, MailIcon, MessageSquarePlusIcon, MoreHorizontalIcon, XIcon } from 'lucide-react'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { PURCHASING_TABS } from '@/features/inventory/sections'
import { DeliveryActionDialog, type DeliveryAction } from '@/features/purchasing/components/delivery-actions'
import { SupplierSelect } from '@/features/purchasing/components/supplier-select'
import { daysLateLabel, deliveriesQuery, DELIVERIES_VIEWS, useExpectedDeliveriesQuery, type DeliveriesView, type ExpectedDelivery } from '@/features/purchasing/deliveries'
import { formatDateTime } from '@/features/web-orders/orders'
import { useI18n } from '@/i18n/use-i18n'
import { trimDecimal } from '@/lib/money'
import { cn } from '@/lib/utils'

const ALL = '__all__'

/** /purchasing/expected-deliveries — open purchase orders by expected date: chase the late ones (SC5). */
export function ExpectedDeliveriesPage() {
  const me = useAuth()
  const can = useCan()
  const { t, money: formatMoney } = useI18n()
  const manage = can('purchases.manage')
  const [params, setParams] = useSearchParams()
  const requested = params.get('view') as DeliveriesView | null
  const view: DeliveriesView = DELIVERIES_VIEWS.some((v) => v.value === requested) ? (requested as DeliveriesView) : 'overdue'
  const supplierId = params.get('supplier_id') ?? ''
  const branchId = params.get('branch_id') ?? ''
  const [page, setPage] = useState(1)
  const [acting, setActing] = useState<{ row: ExpectedDelivery; action: DeliveryAction } | null>(null)
  const query = deliveriesQuery(view, supplierId, branchId)
  const { data, error, isPending, refetch } = useExpectedDeliveriesQuery({ ...query, page })

  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
    setPage(1)
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('purchasing.title')}
        description={t('purchasing.deliveries.description')}
        actions={<PageItem id="export"><ExportMenu list="expectedDeliveries" title={t('purchasing.export.expectedDeliveries')} query={query} disabled={!data?.items.length} /></PageItem>}
      />
      <SectionTabs tabs={PURCHASING_TABS} label={t('purchasing.sections')} />
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-end gap-3">
          <PageItem id="view">
            <Tabs value={view} onValueChange={(v) => update('view', v === 'overdue' ? '' : v)}>
              <TabsList aria-label={t('purchasing.deliveries.which')}>
                {DELIVERIES_VIEWS.map((v) => <TabsTrigger key={v.value} value={v.value}>{t(`purchasing.deliveries.view.${v.value}`)}</TabsTrigger>)}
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
                <Label htmlFor="deliveries-branch" className="sr-only">{t('purchasing.branch')}</Label>
                <Select value={branchId || ALL} onValueChange={(v) => update('branch_id', v === ALL ? '' : v)}>
                  <SelectTrigger id="deliveries-branch" className="w-48" aria-label={t('purchasing.branch')}><SelectValue /></SelectTrigger>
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
        {isPending ? (
          <LoadingState rows={4} label={t('purchasing.deliveries.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={view === 'overdue' ? t('purchasing.deliveries.emptyOverdue') : view === 'today' ? t('purchasing.deliveries.emptyToday') : view === 'this_week' ? t('purchasing.deliveries.emptyWeek') : t('purchasing.deliveries.emptyAll')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={t('purchasing.deliveries.table')}>
                <TableHeader>
                  <TableRow>
                    <TableHead column="order">{t('purchasing.deliveries.order')}</TableHead>
                    <TableHead column="supplier">{t('purchasing.col.supplier')}</TableHead>
                    <TableHead column="branch" className="hidden lg:table-cell">{t('purchasing.branch')}</TableHead>
                    <TableHead column="expected">{t('purchasing.deliveries.expected')}</TableHead>
                    <TableHead column="late">{t('purchasing.deliveries.late')}</TableHead>
                    <TableHead column="open_lines" className="hidden text-right md:table-cell">{t('purchasing.deliveries.openLines')}</TableHead>
                    <TableHead column="open_qty" className="hidden text-right lg:table-cell">{t('purchasing.deliveries.openQty')}</TableHead>
                    <TableHead column="open_value" className="text-right">{t('purchasing.deliveries.openValue')}</TableHead>
                    <TableHead column="last_follow_up" className="hidden xl:table-cell">{t('purchasing.deliveries.lastFollowUp')}</TableHead>
                    <TableHead column="reminders" className="hidden text-right sm:table-cell">{t('purchasing.deliveries.reminders')}</TableHead>
                    {manage && <TableHead column="actions" className="w-10"><span className="sr-only">{t('purchasing.col.actions')}</span></TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((row) => (
                    <TableRow key={row.id} aria-label={row.number}>
                      <TableCell column="order"><Link to={`/purchasing/orders/${row.id}`} className="font-mono text-sm underline-offset-4 hover:underline">{row.number}</Link></TableCell>
                      <TableCell column="supplier" className="text-sm">{row.supplier?.name ?? '—'}</TableCell>
                      <TableCell column="branch" className="hidden text-sm lg:table-cell">{row.branch?.name ?? '—'}</TableCell>
                      <TableCell column="expected" className="text-sm">
                        {row.expected_date ?? '—'}
                        {row.original_expected_date && row.original_expected_date !== row.expected_date && <div className="text-xs text-muted-foreground">{t('purchasing.deliveries.originally', { date: row.original_expected_date })}</div>}
                      </TableCell>
                      <TableCell column="late" className={cn('text-sm', row.days_late > 0 ? 'font-medium text-destructive' : 'text-muted-foreground')} data-testid={`days-late-${row.id}`}>{daysLateLabel(row.days_late)}</TableCell>
                      <TableCell column="open_lines" className="hidden text-right font-mono text-sm md:table-cell">{row.open_lines}</TableCell>
                      <TableCell column="open_qty" className="hidden text-right font-mono text-sm lg:table-cell">{trimDecimal(row.open_quantity)}</TableCell>
                      <TableCell column="open_value" className="text-right font-mono text-sm">{formatMoney(row.open_value, row.currency)}</TableCell>
                      <TableCell column="last_follow_up" className="hidden max-w-64 text-sm xl:table-cell">
                        {row.last_follow_up ? (
                          <>
                            <div className="truncate" title={row.last_follow_up.note}>{row.last_follow_up.note}</div>
                            <div className="text-xs text-muted-foreground">{formatDateTime(row.last_follow_up.at, me.organization?.timezone)}{row.last_follow_up.by && ` · ${row.last_follow_up.by.name}`}</div>
                          </>
                        ) : <span className="text-muted-foreground">{t('purchasing.deliveries.none')}</span>}
                      </TableCell>
                      <TableCell column="reminders" className="hidden text-right font-mono text-sm sm:table-cell">{row.reminder_count}</TableCell>
                      {manage && (
                        <TableCell column="actions">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon-sm" aria-label={t('purchasing.deliveries.actionsFor', { number: row.number })}><MoreHorizontalIcon /></Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => setActing({ row, action: 'date' })}><CalendarClockIcon /> {t('purchasing.order.changeDate')}</DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => setActing({ row, action: 'follow-up' })}><MessageSquarePlusIcon /> {t('purchasing.order.addFollowUp')}</DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => setActing({ row, action: 'remind' })}><MailIcon /> {t('purchasing.order.emailReminder')}</DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>
      {acting && <DeliveryActionDialog key={`${acting.row.id}-${acting.action}`} order={acting.row} action={acting.action} onClose={() => setActing(null)} />}
    </div>
  )
}

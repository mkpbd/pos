import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { CalendarClockIcon, MailIcon, MessageSquarePlusIcon, MoreHorizontalIcon, XIcon } from 'lucide-react'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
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
import { formatMoney, trimDecimal } from '@/lib/money'
import { cn } from '@/lib/utils'

const ALL = '__all__'

/** /purchasing/expected-deliveries — open purchase orders by expected date: chase the late ones (SC5). */
export function ExpectedDeliveriesPage() {
  const me = useAuth()
  const can = useCan()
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
        title="Purchasing"
        description="Purchase orders still to be delivered, by expected date. Chase the late ones: change the date, note a follow-up or e-mail a reminder."
        actions={<ExportMenu list="expectedDeliveries" query={query} disabled={!data?.items.length} />}
      />
      <SectionTabs tabs={PURCHASING_TABS} label="Purchasing sections" />
      <div className="flex flex-wrap items-end gap-3">
        <Tabs value={view} onValueChange={(v) => update('view', v === 'overdue' ? '' : v)}>
          <TabsList aria-label="Which deliveries">
            {DELIVERIES_VIEWS.map((v) => <TabsTrigger key={v.value} value={v.value}>{v.label}</TabsTrigger>)}
          </TabsList>
        </Tabs>
        <div className="flex w-64 items-center gap-1">
          <SupplierSelect value={supplierId || null} onChange={(id) => update('supplier_id', id)} />
          {supplierId && <Button variant="ghost" size="icon-sm" aria-label="All suppliers" onClick={() => update('supplier_id', '')}><XIcon /></Button>}
        </div>
        {me.branches.length > 1 && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="deliveries-branch" className="sr-only">Branch</Label>
            <Select value={branchId || ALL} onValueChange={(v) => update('branch_id', v === ALL ? '' : v)}>
              <SelectTrigger id="deliveries-branch" className="w-48" aria-label="Branch"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All branches</SelectItem>
                {me.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
      {isPending ? (
        <LoadingState rows={4} label="Loading expected deliveries" />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        <EmptyState title={view === 'overdue' ? 'Nothing overdue' : view === 'today' ? 'Nothing expected today' : view === 'this_week' ? 'Nothing expected this week' : 'No open purchase orders'} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label="Expected deliveries">
              <TableHeader>
                <TableRow>
                  <TableHead>Order</TableHead>
                  <TableHead>Supplier</TableHead>
                  <TableHead className="hidden lg:table-cell">Branch</TableHead>
                  <TableHead>Expected</TableHead>
                  <TableHead>Late</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Open lines</TableHead>
                  <TableHead className="hidden text-right lg:table-cell">Open qty</TableHead>
                  <TableHead className="text-right">Open value</TableHead>
                  <TableHead className="hidden xl:table-cell">Last follow-up</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Reminders</TableHead>
                  {manage && <TableHead className="w-10"><span className="sr-only">Actions</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((row) => (
                  <TableRow key={row.id} aria-label={row.number}>
                    <TableCell><Link to={`/purchasing/orders/${row.id}`} className="font-mono text-sm underline-offset-4 hover:underline">{row.number}</Link></TableCell>
                    <TableCell className="text-sm">{row.supplier?.name ?? '—'}</TableCell>
                    <TableCell className="hidden text-sm lg:table-cell">{row.branch?.name ?? '—'}</TableCell>
                    <TableCell className="text-sm">
                      {row.expected_date ?? '—'}
                      {row.original_expected_date && row.original_expected_date !== row.expected_date && <div className="text-xs text-muted-foreground">originally {row.original_expected_date}</div>}
                    </TableCell>
                    <TableCell className={cn('text-sm', row.days_late > 0 ? 'font-medium text-destructive' : 'text-muted-foreground')} data-testid={`days-late-${row.id}`}>{daysLateLabel(row.days_late)}</TableCell>
                    <TableCell className="hidden text-right font-mono text-sm md:table-cell">{row.open_lines}</TableCell>
                    <TableCell className="hidden text-right font-mono text-sm lg:table-cell">{trimDecimal(row.open_quantity)}</TableCell>
                    <TableCell className="text-right font-mono text-sm">{formatMoney(row.open_value, row.currency)}</TableCell>
                    <TableCell className="hidden max-w-64 text-sm xl:table-cell">
                      {row.last_follow_up ? (
                        <>
                          <div className="truncate" title={row.last_follow_up.note}>{row.last_follow_up.note}</div>
                          <div className="text-xs text-muted-foreground">{formatDateTime(row.last_follow_up.at, me.organization?.timezone)}{row.last_follow_up.by && ` · ${row.last_follow_up.by.name}`}</div>
                        </>
                      ) : <span className="text-muted-foreground">None</span>}
                    </TableCell>
                    <TableCell className="hidden text-right font-mono text-sm sm:table-cell">{row.reminder_count}</TableCell>
                    {manage && (
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${row.number}`}><MoreHorizontalIcon /></Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => setActing({ row, action: 'date' })}><CalendarClockIcon /> Change date</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setActing({ row, action: 'follow-up' })}><MessageSquarePlusIcon /> Add follow-up</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setActing({ row, action: 'remind' })}><MailIcon /> E-mail reminder</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <PaginationBar pagination={data.pagination} onPageChange={setPage} />
        </>
      )}
      {acting && <DeliveryActionDialog key={`${acting.row.id}-${acting.action}`} order={acting.row} action={acting.action} onClose={() => setActing(null)} />}
    </div>
  )
}

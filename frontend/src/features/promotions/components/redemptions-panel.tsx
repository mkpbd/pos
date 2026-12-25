import { useState } from 'react'
import { Link } from 'react-router'
import { CardHead } from '@/components/common/card-head'
import { useItemWords } from '@/components/common/page-part-context'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useRedemptionsQuery, type Promotion, type Redemption } from '@/features/promotions/api'
import { formatDateTime } from '@/features/web-orders/orders'
import { useI18n } from '@/i18n/use-i18n'

/** The customer's name when the order belongs to an account, else null. */
function customerName(r: Redemption): string | null {
  if (r.customer_name) return r.customer_name
  if (!r.customer) return null
  return typeof r.customer === 'string' ? r.customer : r.customer.name
}

/** Orders that used the offer (recorded at placement; append-only). */
export function RedemptionsPanel({ promotion }: { promotion: Promotion }) {
  const me = useAuth()
  const can = useCan()
  const { t, money } = useI18n()
  const words = useItemWords()
  const timeZone = me.organization?.timezone
  const currency = me.organization?.base_currency
  const [page, setPage] = useState(1)
  const redemptions = useRedemptionsQuery(promotion.id, page)
  const canOpenOrders = can('web_orders.view')
  const canOpenSales = can('sales.view')

  return (
    <Card>
      <CardHead title={t('promotions.redemptions.title')} description={t('promotions.redemptions.description')} />
      <CardContent className="flex flex-col gap-4">
        {redemptions.isPending ? (
          <LoadingState label={t('promotions.redemptions.loading')} />
        ) : redemptions.error ? (
          <ErrorState error={redemptions.error} onRetry={() => redemptions.refetch()} />
        ) : redemptions.data.items.length === 0 ? (
          <EmptyState title={t('promotions.redemptions.empty')} description={t('promotions.redemptions.emptyHint')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={words('heading', t('promotions.redemptions.title'))}>
                <TableHeader>
                  <TableRow>
                    <TableHead column="order">{t('promotions.redemptions.col.order')}</TableHead>
                    <TableHead column="customer">{t('promotions.redemptions.col.customer')}</TableHead>
                    <TableHead column="discount" className="text-right">{t('promotions.redemptions.col.discount')}</TableHead>
                    <TableHead column="date" className="hidden sm:table-cell">{t('promotions.redemptions.col.date')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {redemptions.data.items.map((r, i) => {
                    const name = customerName(r)
                    return (
                      <TableRow key={r.id ?? `${r.order_id}-${i}`}>
                        <TableCell column="order">
                          {r.sale_id ? (
                            // POS1a: a sale at the till.
                            canOpenSales ? (
                              <Link to={`/sales/${r.sale_id}`} className="font-mono text-sm underline-offset-4 hover:underline">{r.sale_number ?? r.order_number ?? t('promotions.redemptions.tillSale')}</Link>
                            ) : (
                              <span className="font-mono text-sm">{r.sale_number ?? r.order_number ?? t('promotions.redemptions.tillSale')}</span>
                            )
                          ) : canOpenOrders ? (
                            <Link to={`/web-orders/${r.order_id}`} className="font-mono text-sm underline-offset-4 hover:underline">{r.order_number}</Link>
                          ) : (
                            <span className="font-mono text-sm">{r.order_number}</span>
                          )}
                          {r.coupon_code && <div className="font-mono text-xs text-muted-foreground">{r.coupon_code}</div>}
                        </TableCell>
                        <TableCell column="customer" className="text-sm">
                          {name ?? <span className="text-muted-foreground">{t('promotions.redemptions.guest')}</span>}
                          {r.email && <div className="text-xs break-all text-muted-foreground">{r.email}</div>}
                        </TableCell>
                        <TableCell column="discount" className="text-right font-mono whitespace-nowrap">{money(r.amount, currency)}</TableCell>
                        <TableCell column="date" className="hidden text-sm whitespace-nowrap sm:table-cell">{formatDateTime(r.created_at, timeZone)}</TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
            <PaginationBar pagination={redemptions.data.pagination} onPageChange={setPage} />
          </>
        )}
      </CardContent>
    </Card>
  )
}

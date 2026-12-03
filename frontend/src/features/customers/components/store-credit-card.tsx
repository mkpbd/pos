import { useState } from 'react'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { PaginationBar } from '@/components/common/pagination-bar'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { StoreCreditDialog } from '@/features/customers/components/store-credit-dialog'
import {
  STORE_CREDIT_ENTRY_LABELS,
  STORE_CREDIT_METHODS,
  useStoreCreditEntriesQuery,
  useStoreCreditQuery,
  type StoreCreditAction,
} from '@/features/customers/store-credit-api'
import { enumLabel, methodLabel } from '@/i18n/labels'
import { useI18n } from '@/i18n/use-i18n'
import { isZeroDecimal } from '@/lib/money'
import { cn } from '@/lib/utils'

/**
 * POS1b: the customer's store credit (store_credit.view) — balance, paged entries, "Add advance"
 * (payments.collect), "Adjust" and "Pay out" (store_credit.manage).
 */
export function StoreCreditCard({ customer }: { customer: { id: string; name: string } }) {
  const me = useAuth()
  const can = useCan()
  const { t, money, dateTime } = useI18n()
  const timeZone = me.organization?.timezone
  const when = (iso: string) => dateTime(iso, { timeZone, dateStyle: 'medium', timeStyle: 'short' })
  const [page, setPage] = useState(1)
  const [action, setAction] = useState<StoreCreditAction | null>(null)
  const credit = useStoreCreditQuery(customer.id)
  const entries = useStoreCreditEntriesQuery(customer.id, page)
  const currency = credit.data?.currency ?? me.organization?.base_currency
  const canManage = can('store_credit.manage')
  const balance = credit.data?.balance ?? null
  const hasBalance = balance !== null && !isZeroDecimal(balance)

  return (
    <Card size="sm" aria-labelledby="store-credit-title" role="region">
      <CardHeader>
        <CardTitle id="store-credit-title">{t('customers.credit.title')}</CardTitle>
        {(can('payments.collect') || canManage) && (
          <CardAction className="flex flex-wrap justify-end gap-2">
            {can('payments.collect') && <Button size="sm" onClick={() => setAction('top_up')}>{t('customers.credit.addAdvance')}</Button>}
            {canManage && <Button size="sm" variant="outline" onClick={() => setAction('adjustment')}>{t('customers.credit.adjust')}</Button>}
            {canManage && <Button size="sm" variant="outline" disabled={!hasBalance} onClick={() => setAction('withdrawal')}>{t('customers.credit.payOut')}</Button>}
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {credit.isPending ? (
          <LoadingState rows={1} label={t('customers.credit.loading')} />
        ) : credit.error ? (
          <ErrorState error={credit.error} onRetry={() => credit.refetch()} />
        ) : (
          <div>
            <div className="font-mono text-xl font-semibold" data-testid="store-credit-balance">{money(credit.data.balance, currency)}</div>
            <div className="text-xs text-muted-foreground">
              {credit.data.last_activity_at ? t('customers.credit.lastActivity', { when: when(credit.data.last_activity_at) }) : t('customers.credit.noActivity')}
            </div>
          </div>
        )}

        {entries.isPending ? (
          <LoadingState rows={2} label={t('customers.credit.entriesLoading')} />
        ) : entries.error ? (
          <ErrorState error={entries.error} onRetry={() => entries.refetch()} />
        ) : entries.data.items.length === 0 ? null : (
          <>
            <div className="overflow-x-auto">
              <Table aria-label={t('customers.credit.entries')}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('customers.credit.col.date')}</TableHead>
                    <TableHead>{t('customers.credit.col.entry')}</TableHead>
                    <TableHead className="text-right">{t('customers.credit.col.amount')}</TableHead>
                    <TableHead className="text-right">{t('customers.credit.col.balance')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {entries.data.items.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="text-sm whitespace-nowrap">{when(e.created_at)}</TableCell>
                      <TableCell className="text-sm">
                        {enumLabel(t, 'customers.credit.entry', e.type, STORE_CREDIT_ENTRY_LABELS[e.type] ?? e.type)}
                        {e.method && <span className="text-muted-foreground"> · {e.method in STORE_CREDIT_METHODS ? methodLabel(t, e.method) : e.method}</span>}
                        {(e.receipt_number || e.reference_number) && <span className="font-mono text-xs text-muted-foreground"> {e.receipt_number ?? e.reference_number}</span>}
                        {(e.note || e.created_by?.name) && (
                          <div className="text-xs text-muted-foreground">{[e.note, e.created_by?.name && t('customers.credit.by', { name: e.created_by.name })].filter(Boolean).join(' · ')}</div>
                        )}
                      </TableCell>
                      <TableCell className={cn('text-right font-mono', e.amount.startsWith('-') ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400')}>
                        {e.amount.startsWith('-') ? money(e.amount) : `+${money(e.amount)}`}
                      </TableCell>
                      <TableCell className="text-right font-mono">{money(e.balance_after)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PaginationBar pagination={entries.data.pagination} onPageChange={setPage} />
          </>
        )}
      </CardContent>
      <StoreCreditDialog action={action} onOpenChange={(o) => !o && setAction(null)} customer={customer} balance={balance} currency={currency} />
    </Card>
  )
}

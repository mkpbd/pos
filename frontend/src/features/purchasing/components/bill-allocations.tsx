import type { ReactNode } from 'react'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  allocatedTotal,
  billKey,
  billLabel,
  debitLabel,
  fillOldestFirst,
  oldestDueFirst,
  unappliedAmount,
  type AllocationProblems,
  type AllocationValues,
  type SupplierBill,
} from '@/features/purchasing/bills'
import { useI18n, useT } from '@/i18n/use-i18n'
import { compareDecimal, isZeroDecimal } from '@/lib/money'

export function OverdueBadge({ days }: { days: number | null | undefined }) {
  const t = useT()
  if (!days || days <= 0) return null
  return <Badge variant="destructive">{t('purchasing.bills.overdue', { count: days })}</Badge>
}

type Props = {
  bills: SupplierBill[] | undefined
  isPending: boolean
  error: Error | null
  onRetry: () => void
  values: AllocationValues
  onChange: (values: AllocationValues) => void
  /** The money being applied: the payment amount, or a credit's unallocated amount. */
  total: string
  problems: AllocationProblems
  currency?: string
  fillLabel: string
  remainderLabel: string
  /** Shown instead of the remainder while no bill has an amount. */
  emptyHint?: ReactNode
}

/** Open bills with an amount box each, "oldest first" filling and what is left unapplied (SC4a). */
export function BillAllocations({ bills, isPending, error, onRetry, values, onChange, total, problems, currency, fillLabel, remainderLabel, emptyHint }: Props) {
  const { t, money: formatMoney } = useI18n()
  if (isPending) return <LoadingState rows={2} label={t('purchasing.allocations.loading')} />
  if (error) return <ErrorState error={error} onRetry={onRetry} />
  const open = oldestDueFirst(bills ?? [])
  if (open.length === 0) return <p className="text-sm text-muted-foreground">{t('purchasing.allocations.none')}{emptyHint ? t('purchasing.allocations.noneAdvance') : ''}</p>

  const applied = allocatedTotal(values)
  const nothing = isZeroDecimal(applied)
  const left = unappliedAmount(total, values)

  return (
    <section aria-label={t('purchasing.allocations.section')} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{t('purchasing.allocations.heading')}</h3>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => onChange(fillOldestFirst(total, open))}>{fillLabel}</Button>
          {!nothing && <Button type="button" size="sm" variant="ghost" onClick={() => onChange({})}>{t('purchasing.clear')}</Button>}
        </div>
      </div>
      <div className="max-h-64 overflow-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('purchasing.bills.bill')}</TableHead>
              <TableHead className="hidden sm:table-cell">{t('purchasing.col.due')}</TableHead>
              <TableHead className="text-right">{t('purchasing.bills.open')}</TableHead>
              <TableHead className="w-32 text-right">{t('purchasing.allocations.pay')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {open.map((bill) => {
              const key = billKey(bill)
              const label = billLabel(bill)
              const problem = problems.bills[key]
              return (
                <TableRow key={key}>
                  <TableCell className="text-sm">
                    <div className="font-mono">{label}</div>
                    <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                      {bill.number && debitLabel(bill.type)} {bill.date}
                      <OverdueBadge days={bill.days_overdue} />
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-sm sm:table-cell">{bill.due_date ?? '—'}</TableCell>
                  <TableCell className="text-right font-mono text-sm">{formatMoney(bill.open)}</TableCell>
                  <TableCell className="text-right">
                    <Input
                      inputMode="decimal"
                      className="h-8 text-right"
                      aria-label={t('purchasing.allocations.amountFor', { label })}
                      aria-invalid={!!problem || undefined}
                      value={values[key] ?? ''}
                      onChange={(e) => onChange({ ...values, [key]: e.target.value })}
                    />
                    {problem && <div className="mt-1 text-xs text-destructive">{problem}</div>}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
      {problems.total && <p role="alert" className="text-sm text-destructive">{problems.total}</p>}
      {nothing && emptyHint ? (
        <div className="text-sm text-muted-foreground">{emptyHint}</div>
      ) : (
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 text-sm">
          <dt className="text-muted-foreground">{t('purchasing.allocations.applied')}</dt>
          <dd className="text-right font-mono">{formatMoney(applied, currency)}</dd>
          {compareDecimal(left, '0') > 0 && (
            <>
              <dt className="text-muted-foreground">{remainderLabel}</dt>
              <dd className="text-right font-mono" data-testid="unapplied">{formatMoney(left, currency)}</dd>
            </>
          )}
        </dl>
      )}
    </section>
  )
}

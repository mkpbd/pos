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
  DEBIT_LABELS,
  fillOldestFirst,
  oldestDueFirst,
  unappliedAmount,
  type AllocationProblems,
  type AllocationValues,
  type SupplierBill,
} from '@/features/purchasing/bills'
import { compareDecimal, formatMoney, isZeroDecimal } from '@/lib/money'

export function OverdueBadge({ days }: { days: number | null | undefined }) {
  if (!days || days <= 0) return null
  return <Badge variant="destructive">{days === 1 ? '1 day overdue' : `${days} days overdue`}</Badge>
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
  if (isPending) return <LoadingState rows={2} label="Loading open bills" />
  if (error) return <ErrorState error={error} onRetry={onRetry} />
  const open = oldestDueFirst(bills ?? [])
  if (open.length === 0) return <p className="text-sm text-muted-foreground">No open bills.{emptyHint ? ' The whole amount stays as an advance.' : ''}</p>

  const applied = allocatedTotal(values)
  const nothing = isZeroDecimal(applied)
  const left = unappliedAmount(total, values)

  return (
    <section aria-label="Bills to pay" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">Open bills</h3>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => onChange(fillOldestFirst(total, open))}>{fillLabel}</Button>
          {!nothing && <Button type="button" size="sm" variant="ghost" onClick={() => onChange({})}>Clear</Button>}
        </div>
      </div>
      <div className="max-h-64 overflow-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Bill</TableHead>
              <TableHead className="hidden sm:table-cell">Due</TableHead>
              <TableHead className="text-right">Open</TableHead>
              <TableHead className="w-32 text-right">Pay</TableHead>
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
                      {bill.number && DEBIT_LABELS[bill.type]} {bill.date}
                      <OverdueBadge days={bill.days_overdue} />
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-sm sm:table-cell">{bill.due_date ?? '—'}</TableCell>
                  <TableCell className="text-right font-mono text-sm">{formatMoney(bill.open)}</TableCell>
                  <TableCell className="text-right">
                    <Input
                      inputMode="decimal"
                      className="h-8 text-right"
                      aria-label={`Amount for ${label}`}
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
          <dt className="text-muted-foreground">Applied to bills</dt>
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

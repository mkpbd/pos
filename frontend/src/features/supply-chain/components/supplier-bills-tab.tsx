import { useState } from 'react'
import { Link } from 'react-router'
import { Undo2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import { ApplyCreditDialog } from '@/features/purchasing/components/apply-credit-dialog'
import { OverdueBadge } from '@/features/purchasing/components/bill-allocations'
import { BILL_STATUS, billLabel, billPath, creditKey, creditLabel, DEBIT_LABELS, oldestDueFirst, useOpenBillsQuery, useSupplierAllocationsQuery, useUnapplyMutation } from '@/features/purchasing/bills'
import { RecordPaymentDialog } from '@/features/purchasing/pages/payment-pages'
import { compareDecimal, formatMoney, sumDecimals } from '@/lib/money'

/** Supplier page → Bills & advance (SC4a): open bills, unapplied credit with Apply, and what each credit paid (Unapply). */
export function SupplierBillsTab({ supplierId, currency }: { supplierId: string; currency?: string }) {
  const can = useCan()
  const canPay = can('purchases.pay')
  const bills = useOpenBillsQuery(supplierId)
  const credits = useSupplierAllocationsQuery(supplierId)
  const unapply = useUnapplyMutation()
  const [applying, setApplying] = useState<string | null | false>(false)
  const [paying, setPaying] = useState(false)

  const open = oldestDueFirst(bills.data?.items ?? [])
  const openTotal = sumDecimals(open.map((b) => b.open))
  const advance = credits.data?.unallocated_total ?? '0.00'
  const unapplied = (credits.data?.credits ?? []).filter((c) => compareDecimal(c.unallocated, '0') > 0)
  const applied = (credits.data?.credits ?? []).flatMap((c) => c.allocations.map((a) => ({ credit: c, allocation: a })))

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-6">
          <dl className="flex flex-wrap gap-8 text-sm">
            <div><dt className="text-muted-foreground">Open bills</dt><dd className="font-mono text-lg font-semibold">{bills.data ? formatMoney(openTotal, currency) : '—'}</dd></div>
            <div><dt className="text-muted-foreground">Advance (unapplied credit)</dt><dd className="font-mono text-lg font-semibold">{credits.data ? formatMoney(advance, currency) : '—'}</dd></div>
          </dl>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm"><Link to={`/purchasing/bills?supplier_id=${supplierId}`}>All bills</Link></Button>
            {canPay && unapplied.length > 0 && open.length > 0 && <Button variant="outline" size="sm" onClick={() => setApplying(null)}>Apply credit</Button>}
            {canPay && <Button size="sm" onClick={() => setPaying(true)}>Record payment</Button>}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Open bills</CardTitle><CardDescription>Oldest due date first.</CardDescription></CardHeader>
        <CardContent>
          {bills.isPending ? (
            <LoadingState rows={3} label="Loading open bills" />
          ) : bills.error ? (
            <ErrorState error={bills.error} onRetry={() => bills.refetch()} />
          ) : open.length === 0 ? (
            <p className="text-sm text-muted-foreground">No open bills.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table aria-label="Open bills">
                <TableHeader>
                  <TableRow>
                    <TableHead>Bill</TableHead>
                    <TableHead className="hidden sm:table-cell">Date</TableHead>
                    <TableHead>Due</TableHead>
                    <TableHead className="text-right">Open</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {open.map((b) => {
                    const path = billPath(b)
                    return (
                      <TableRow key={`${b.type}-${b.id ?? ''}`}>
                        <TableCell className="text-sm">
                          {path ? <Link to={path} className="font-mono hover:underline">{billLabel(b)}</Link> : <span className="font-mono">{billLabel(b)}</span>}
                          {b.number && <span className="ml-1 text-xs text-muted-foreground">{DEBIT_LABELS[b.type]}</span>}
                        </TableCell>
                        <TableCell className="hidden text-sm sm:table-cell">{b.date}</TableCell>
                        <TableCell className="text-sm"><span className="mr-1">{b.due_date ?? '—'}</span><OverdueBadge days={b.days_overdue} /></TableCell>
                        <TableCell className="text-right font-mono text-sm">{formatMoney(b.open)}</TableCell>
                        <TableCell><Badge variant={BILL_STATUS[b.status].variant}>{BILL_STATUS[b.status].label}</Badge></TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Advance and applied credit</CardTitle><CardDescription>Payments and returns, and the bills they settle. Unapplying re-opens the bill; what you owe does not change.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-4">
          {credits.isPending ? (
            <LoadingState rows={3} label="Loading credits" />
          ) : credits.error ? (
            <ErrorState error={credits.error} onRetry={() => credits.refetch()} />
          ) : (
            <>
              {unapplied.length === 0 ? (
                <p className="text-sm text-muted-foreground">No advance: every payment and return is applied to a bill.</p>
              ) : (
                <ul aria-label="Unapplied credit" className="flex flex-col divide-y rounded-md border">
                  {unapplied.map((c) => (
                    <li key={creditKey(c)} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                      <span>{creditLabel(c)} {c.date && <span className="text-muted-foreground">· {c.date}</span>}</span>
                      <span className="flex items-center gap-3">
                        <span className="font-mono">{formatMoney(c.unallocated, currency)} unapplied</span>
                        {canPay && open.length > 0 && <Button size="sm" variant="outline" aria-label={`Apply ${creditLabel(c)}`} onClick={() => setApplying(creditKey(c))}>Apply</Button>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {applied.length > 0 && (
                <div className="overflow-x-auto">
                  <Table aria-label="Applied credit">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Credit</TableHead>
                        <TableHead>Bill</TableHead>
                        <TableHead className="hidden sm:table-cell">Applied on</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                        {canPay && <TableHead><span className="sr-only">Actions</span></TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {applied.map(({ credit, allocation: a }) => (
                        <TableRow key={a.id}>
                          <TableCell className="text-sm">{creditLabel(credit)}</TableCell>
                          <TableCell className="text-sm"><span className="font-mono">{a.number ?? DEBIT_LABELS[a.debit_type]}</span></TableCell>
                          <TableCell className="hidden text-sm sm:table-cell">{a.allocated_on ?? '—'}</TableCell>
                          <TableCell className="text-right font-mono text-sm">{formatMoney(a.amount)}</TableCell>
                          {canPay && (
                            <TableCell className="text-right">
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={unapply.isPending}
                                aria-label={`Unapply ${creditLabel(credit)} from ${a.number ?? DEBIT_LABELS[a.debit_type]}`}
                                onClick={() => unapply.mutate(a.id, { onSuccess: () => toast.success('Unapplied: the bill is open again.'), onError: (e) => toast.error(e.message) })}
                              >
                                <Undo2Icon data-icon="inline-start" /> Unapply
                              </Button>
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {canPay && credits.data && (
        <ApplyCreditDialog
          supplierId={supplierId}
          credits={credits.data.credits}
          initial={applying || null}
          open={applying !== false}
          onOpenChange={(o) => { if (!o) setApplying(false) }}
          currency={currency}
        />
      )}
      {canPay && <RecordPaymentDialog open={paying} onOpenChange={setPaying} supplierId={supplierId} />}
    </div>
  )
}

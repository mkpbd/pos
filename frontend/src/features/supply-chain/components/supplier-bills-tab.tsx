import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Undo2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { useItemWords } from '@/components/common/page-part-context'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import { ApplyCreditDialog } from '@/features/purchasing/components/apply-credit-dialog'
import { OverdueBadge } from '@/features/purchasing/components/bill-allocations'
import { BILL_STATUS, billLabel, billPath, billStatusLabel, creditKey, creditLabel, debitLabel, oldestDueFirst, useOpenBillsQuery, useSupplierAllocationsQuery, useUnapplyMutation } from '@/features/purchasing/bills'
import { RecordPaymentDialog } from '@/features/purchasing/pages/payment-pages'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { compareDecimal, sumDecimals } from '@/lib/money'

/** The table in a card, named as the card's heading says (a page design can change those words). */
function NamedTable({ label, children }: { label: string; children: ReactNode }) {
  const words = useItemWords()
  return <Table aria-label={words('heading', label)}>{children}</Table>
}

/** Supplier page → Bills & advance (SC4a): open bills, unapplied credit with Apply, and what each credit paid (Unapply). */
export function SupplierBillsTab({ supplierId, currency }: { supplierId: string; currency?: string }) {
  const can = useCan()
  const { t, money } = useI18n()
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
    <PageLayout className="flex flex-col gap-4">
      <PagePart id="bills_summary">
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-6">
            <dl className="flex flex-wrap gap-8 text-sm">
              <PageItem id="open_total">{(words) => <div><dt className="text-muted-foreground">{words(t('supplyChain.bills.openBills'))}</dt><dd className="font-mono text-lg font-semibold">{bills.data ? money(openTotal, currency) : '—'}</dd></div>}</PageItem>
              <PageItem id="advance">{(words) => <div><dt className="text-muted-foreground">{words(t('supplyChain.bills.advance'))}</dt><dd className="font-mono text-lg font-semibold">{credits.data ? money(advance, currency) : '—'}</dd></div>}</PageItem>
            </dl>
            <PageItems className="flex flex-wrap gap-2">
              <PageItem id="all_bills">{(words) => <Button asChild variant="outline" size="sm"><Link to={`/purchasing/bills?supplier_id=${supplierId}`}>{words(t('supplyChain.bills.allBills'))}</Link></Button>}</PageItem>
              {canPay && unapplied.length > 0 && open.length > 0 && <PageItem id="apply_credit">{(words) => <Button variant="outline" size="sm" onClick={() => setApplying(null)}>{words(t('supplyChain.bills.applyCredit'))}</Button>}</PageItem>}
              {canPay && <PageItem id="record_payment">{(words) => <Button size="sm" onClick={() => setPaying(true)}>{words(t('supplyChain.bills.recordPayment'))}</Button>}</PageItem>}
            </PageItems>
          </CardContent>
        </Card>
      </PagePart>

      <PagePart id="open_bills">
        <Card>
          <CardHeader>
            <PageItem id="heading">{(words) => <CardTitle className="text-base">{words(t('supplyChain.bills.openBills'))}</CardTitle>}</PageItem>
            <PageItem id="intro">{(words) => <CardDescription>{words(t('supplyChain.bills.oldestFirst'))}</CardDescription>}</PageItem>
          </CardHeader>
          <CardContent>
            {bills.isPending ? (
              <LoadingState rows={3} label={t('supplyChain.bills.loading')} />
            ) : bills.error ? (
              <ErrorState error={bills.error} onRetry={() => bills.refetch()} />
            ) : open.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('supplyChain.bills.none')}</p>
            ) : (
              <div className="overflow-x-auto">
                <NamedTable label={t('supplyChain.bills.openBills')}>
                  <TableHeader>
                    <TableRow>
                      <TableHead column="bill">{t('supplyChain.bills.col.bill')}</TableHead>
                      <TableHead column="date" className="hidden sm:table-cell">{t('supplyChain.bills.col.date')}</TableHead>
                      <TableHead column="due">{t('supplyChain.bills.col.due')}</TableHead>
                      <TableHead column="open" className="text-right">{t('supplyChain.bills.col.open')}</TableHead>
                      <TableHead column="status">{t('supplyChain.col.status')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {open.map((b) => {
                      const path = billPath(b)
                      return (
                        <TableRow key={`${b.type}-${b.id ?? ''}`}>
                          <TableCell column="bill" className="text-sm">
                            {path ? <Link to={path} className="font-mono hover:underline">{billLabel(b)}</Link> : <span className="font-mono">{billLabel(b)}</span>}
                            {b.number && <span className="ml-1 text-xs text-muted-foreground">{debitLabel(b.type)}</span>}
                          </TableCell>
                          <TableCell column="date" className="hidden text-sm sm:table-cell">{b.date}</TableCell>
                          <TableCell column="due" className="text-sm"><span className="mr-1">{b.due_date ?? '—'}</span><OverdueBadge days={b.days_overdue} /></TableCell>
                          <TableCell column="open" className="text-right font-mono text-sm">{money(b.open)}</TableCell>
                          <TableCell column="status"><Badge variant={BILL_STATUS[b.status].variant}>{billStatusLabel(b.status)}</Badge></TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </NamedTable>
              </div>
            )}
          </CardContent>
        </Card>
      </PagePart>

      <PagePart id="credits">
        <Card>
          <CardHeader>
            <PageItem id="heading">{(words) => <CardTitle className="text-base">{words(t('supplyChain.bills.creditTitle'))}</CardTitle>}</PageItem>
            <PageItem id="intro">{(words) => <CardDescription>{words(t('supplyChain.bills.creditDescription'))}</CardDescription>}</PageItem>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {credits.isPending ? (
              <LoadingState rows={3} label={t('supplyChain.bills.loadingCredits')} />
            ) : credits.error ? (
              <ErrorState error={credits.error} onRetry={() => credits.refetch()} />
            ) : (
              <>
                {unapplied.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('supplyChain.bills.noAdvance')}</p>
                ) : (
                  <ul aria-label={t('supplyChain.bills.unappliedAria')} className="flex flex-col divide-y rounded-md border">
                    {unapplied.map((c) => (
                      <li key={creditKey(c)} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                        <span>{creditLabel(c)} {c.date && <span className="text-muted-foreground">· {c.date}</span>}</span>
                        <span className="flex items-center gap-3">
                          <span className="font-mono">{t('supplyChain.bills.unapplied', { amount: money(c.unallocated, currency) })}</span>
                          {canPay && open.length > 0 && <PageItem id="apply"><Button size="sm" variant="outline" aria-label={t('supplyChain.bills.applyAria', { credit: creditLabel(c) })} onClick={() => setApplying(creditKey(c))}>{t('supplyChain.bills.apply')}</Button></PageItem>}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {applied.length > 0 && (
                  <div className="overflow-x-auto">
                    <Table aria-label={t('supplyChain.bills.appliedAria')}>
                      <TableHeader>
                        <TableRow>
                          <TableHead column="credit">{t('supplyChain.bills.col.credit')}</TableHead>
                          <TableHead column="bill">{t('supplyChain.bills.col.bill')}</TableHead>
                          <TableHead column="applied_on" className="hidden sm:table-cell">{t('supplyChain.bills.col.appliedOn')}</TableHead>
                          <TableHead column="amount" className="text-right">{t('supplyChain.bills.col.amount')}</TableHead>
                          {canPay && <TableHead column="actions"><span className="sr-only">{t('supplyChain.col.actions')}</span></TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {applied.map(({ credit, allocation: a }) => (
                          <TableRow key={a.id}>
                            <TableCell column="credit" className="text-sm">{creditLabel(credit)}</TableCell>
                            <TableCell column="bill" className="text-sm"><span className="font-mono">{a.number ?? debitLabel(a.debit_type)}</span></TableCell>
                            <TableCell column="applied_on" className="hidden text-sm sm:table-cell">{a.allocated_on ?? '—'}</TableCell>
                            <TableCell column="amount" className="text-right font-mono text-sm">{money(a.amount)}</TableCell>
                            {canPay && (
                              <TableCell column="actions" className="text-right">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={unapply.isPending}
                                  aria-label={t('supplyChain.bills.unapplyAria', { credit: creditLabel(credit), bill: a.number ?? debitLabel(a.debit_type) })}
                                  onClick={() => unapply.mutate(a.id, { onSuccess: () => toast.success(t('supplyChain.bills.unapplied.done')), onError: (e) => toast.error(errorMessage(e)) })}
                                >
                                  <Undo2Icon data-icon="inline-start" /> {t('supplyChain.bills.unapply')}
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
      </PagePart>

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
    </PageLayout>
  )
}

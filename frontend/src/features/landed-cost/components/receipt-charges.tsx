import { Link } from 'react-router'
import { CardHead } from '@/components/common/card-head'
import { PageFields, PageItem } from '@/components/common/page-part'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { GoodsReceipt } from '@/features/purchasing/api'
import { allocationLabel, chargeTypeLabel, sumMoney } from '@/features/landed-cost/allocation'
import { hasLandedCosts } from '@/features/landed-cost/charges'
import { useI18n } from '@/i18n/use-i18n'

/** Read-only charges of a posted receipt with goods, charges and landed totals (server figures). */
export function ReceiptCharges({ receipt }: { receipt: GoodsReceipt }) {
  const { t, money } = useI18n()
  const charges = receipt.charges ?? []
  const vouchers = receipt.landed_cost_vouchers ?? []
  if (!hasLandedCosts(receipt)) return null

  const goods = receipt.goods_total ?? receipt.subtotal
  const chargesTotal = receipt.charges_total ?? sumMoney(charges.map((c) => c.amount))
  const landed = receipt.landed_total ?? sumMoney([goods, chargesTotal])

  return (
    <Card>
      <CardHead title={t('landedCost.receiptCharges.title')} description={t('landedCost.receiptCharges.description')} />
      <CardContent className="flex flex-col gap-4">
        {charges.length > 0 && (
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('landedCost.receiptCharges.table')}>
              <TableHeader>
                <TableRow>
                  <TableHead column="charge">{t('landedCost.charges.charge')}</TableHead>
                  <TableHead column="billed_by" className="hidden sm:table-cell">{t('landedCost.editor.billedBy')}</TableHead>
                  <TableHead column="allocation" className="hidden md:table-cell">{t('landedCost.charges.allocation')}</TableHead>
                  <TableHead column="amount" className="text-right">{t('landedCost.charges.amount')}</TableHead>
                  <TableHead column="tax" className="hidden text-right sm:table-cell">{t('landedCost.charges.tax')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {charges.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell column="charge">
                      <div className="font-medium">{chargeTypeLabel(c.type)}</div>
                      {c.description && <div className="text-xs text-muted-foreground">{c.description}</div>}
                    </TableCell>
                    <TableCell column="billed_by" className="hidden text-sm sm:table-cell">{c.charge_supplier?.name ?? t('landedCost.editor.thisInvoice')}</TableCell>
                    <TableCell column="allocation" className="hidden text-sm md:table-cell">{allocationLabel(c.allocation)}</TableCell>
                    <TableCell column="amount" className="text-right font-mono">{money(c.amount)}</TableCell>
                    <TableCell column="tax" className="hidden text-right font-mono sm:table-cell">{money(c.tax_amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <PageFields as="dl" className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <PageItem id="goods_total">{(words) => <div><dt className="text-muted-foreground">{words(t('landedCost.receiptCharges.goodsTotal'))}</dt><dd className="font-mono font-medium">{money(goods, receipt.currency)}</dd></div>}</PageItem>
          <PageItem id="charges_total">{(words) => <div><dt className="text-muted-foreground">{words(t('landedCost.receiptCharges.chargesTotal'))}</dt><dd className="font-mono font-medium">{money(chargesTotal, receipt.currency)}</dd></div>}</PageItem>
          <PageItem id="landed_total">{(words) => <div><dt className="text-muted-foreground">{words(t('landedCost.receiptCharges.landedTotal'))}</dt><dd className="font-mono font-semibold" data-testid="receipt-landed-total">{money(landed, receipt.currency)}</dd></div>}</PageItem>
          {receipt.payable_total && (
            <PageItem id="payable"><div><dt className="text-muted-foreground">{receipt.supplier?.name ? t('landedCost.receiptCharges.payableTo', { name: receipt.supplier.name }) : t('landedCost.receiptCharges.payableToSupplier')}</dt><dd className="font-mono font-medium" data-testid="receipt-payable-total">{money(receipt.payable_total, receipt.currency)}</dd></div></PageItem>
          )}
        </PageFields>
        {vouchers.length > 0 && (
          <PageItem id="vouchers">
            {(words) => (
              <div className="text-sm">
                <div className="text-muted-foreground">{words(t('landedCost.receiptCharges.laterVouchers'))}</div>
                <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1" aria-label={t('landedCost.receiptCharges.vouchers')}>
                  {vouchers.map((v) => (
                    <li key={v.id}>
                      <Link to={`/purchasing/landed-costs/${v.id}`} className="font-mono underline-offset-4 hover:underline">{v.number}</Link>
                      {v.amount && <span className="ml-1 font-mono text-muted-foreground">{money(v.amount)}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </PageItem>
        )}
      </CardContent>
    </Card>
  )
}

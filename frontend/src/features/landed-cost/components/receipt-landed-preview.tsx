import { useWatch, type Control } from 'react-hook-form'
import { withAcceptedQuantity, type LineValue } from '@/components/common/line-values'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { lineSubtotal, previewLandedCosts, sumMoney } from '@/features/landed-cost/allocation'
import type { ChargeValue } from '@/features/landed-cost/charges'
import { previewBillDiscount, type BillDiscount } from '@/features/purchasing/receipt-pricing'
import { useI18n } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'
import { trimDecimal } from '@/lib/money'

type Form = { lines: LineValue[]; charges: ChargeValue[] }

const MONEY = /^\d{1,16}(\.\d{1,2})?$/
const money = (v: string) => (MONEY.test(v.trim()) ? v.trim() : '0')

/**
 * Live allocation of the receipt's charges over its lines — the landed unit cost each line
 * will enter stock at. Computed exactly like the server (largest remainder, 4-dp unit costs).
 * SC4b: by each line's value after its share of the bill discount.
 */
export function ReceiptLandedPreview<T extends Form>({ control, currency, billDiscount, accepted }: { control: Control<T>; currency?: string; billDiscount?: BillDiscount; accepted?: boolean }) {
  const { t, money: fmt } = useI18n()
  const c = control as unknown as Control<Form>
  const watched = useWatch({ control: c, name: 'lines' }) ?? []
  // SC5: rejected units are not stocked or billed — charges spread over the accepted quantity.
  const lines = accepted ? watched.map(withAcceptedQuantity) : watched
  const charges = useWatch({ control: c, name: 'charges' }) ?? []
  if (charges.length === 0) return null

  const shares = previewBillDiscount(billDiscount, lines.map((l) => lineSubtotal(l.quantity ?? '', l.unit_cost ?? '', l.discount_percent ?? ''))).shares
  const preview = previewLandedCosts(
    lines.map((l, i) => ({ quantity: l.quantity ?? '', unit_cost: l.unit_cost ?? '', discount_percent: l.discount_percent ?? '', bonus_quantity: l.bonus_quantity ?? '', bill_discount_amount: shares[i] })),
    charges.map((ch) => ({ amount: ch.amount ?? '', allocation: ch.allocation })),
  )
  const onInvoice = sumMoney(charges.filter((ch) => !ch.charge_supplier_id).flatMap((ch) => [money(ch.amount), money(ch.tax_amount)]))
  const separate = sumMoney(charges.filter((ch) => ch.charge_supplier_id).flatMap((ch) => [money(ch.amount), money(ch.tax_amount)]))
  const chargeTax = sumMoney(charges.map((ch) => money(ch.tax_amount)))

  return (
    <section aria-labelledby="landed-preview-heading" className="flex flex-col gap-2">
      <h3 id="landed-preview-heading" className="text-sm font-semibold">{t('landedCost.preview.heading')}</h3>
      {preview.problem && <p role="status" className="text-sm text-warning-soft-foreground">{preview.problem}</p>}
      <div className="overflow-x-auto rounded-md border">
        <Table aria-label={t('landedCost.preview.table')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('landedCost.preview.product')}</TableHead>
              <TableHead className="text-right">{t('landedCost.preview.qty')}</TableHead>
              <TableHead className="hidden text-right sm:table-cell">{t('landedCost.preview.unitCost')}</TableHead>
              <TableHead className="hidden text-right md:table-cell">{t('landedCost.preview.lineValue')}</TableHead>
              <TableHead className="text-right">{t('landedCost.preview.charges')}</TableHead>
              <TableHead className="text-right">{t('landedCost.preview.landedUnitCost')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {preview.lines.map((p, i) => {
              const line = lines[i]
              const name = line?.variant?.label ?? t('landedCost.preview.line', { n: i + 1 })
              return (
                <TableRow key={i} aria-label={name}>
                  <TableCell className="font-medium">{name}</TableCell>
                  <TableCell className="text-right font-mono">{trimDecimal(line?.quantity ?? '') || '—'}</TableCell>
                  <TableCell className="hidden text-right font-mono sm:table-cell">{line?.unit_cost ? fmt(line.unit_cost, undefined, 4) : '—'}</TableCell>
                  <TableCell className="hidden text-right font-mono md:table-cell">{fmt(p.subtotal)}</TableCell>
                  <TableCell className="text-right font-mono">{fmt(p.landed_cost)}</TableCell>
                  <TableCell className="text-right font-mono" data-testid={`landed-unit-cost-${i}`}>{p.landed_unit_cost ? fmt(p.landed_unit_cost, undefined, 4) : '—'}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={4} className="text-right">{rich(t('landedCost.preview.goods'), { goods: <span className="hidden md:inline">{fmt(preview.goods_total)}</span> })}</TableCell>
              <TableCell className="text-right font-mono">{fmt(preview.charges_total)}</TableCell>
              <TableCell className="text-right font-mono font-semibold" aria-label={t('landedCost.preview.landedTotal')}>{fmt(preview.landed_total, currency)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
        <div><dt className="text-muted-foreground">{t('landedCost.preview.onInvoice')}</dt><dd className="font-mono">{fmt(onInvoice, currency)}</dd></div>
        <div><dt className="text-muted-foreground">{t('landedCost.preview.separate')}</dt><dd className="font-mono">{fmt(separate, currency)}</dd></div>
        <div><dt className="text-muted-foreground">{t('landedCost.preview.chargeTax')}</dt><dd className="font-mono">{fmt(chargeTax, currency)}</dd></div>
      </dl>
      <p className="text-xs text-muted-foreground">{t('landedCost.preview.note')}</p>
    </section>
  )
}

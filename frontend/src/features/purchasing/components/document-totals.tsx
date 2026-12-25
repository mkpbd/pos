import { useWatch, type Control } from 'react-hook-form'
import { withAcceptedQuantity, type LinesForm } from '@/components/common/line-values'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { variantLabel } from '@/features/inventory/api'
import { effectiveUnitCost, lineSubtotal, lineTax, sumMoney } from '@/features/landed-cost/allocation'
import type { PurchaseLine } from '@/features/purchasing/api'
import { formatVariance, isOverTolerance, previewBillDiscount, priceChecks, type BillDiscount } from '@/features/purchasing/receipt-pricing'
import { useI18n } from '@/i18n/use-i18n'
import type { AdminTranslate } from '@/i18n/types'
import { isZeroDecimal, subtractDecimal, trimDecimal } from '@/lib/money'

/** `id`: what a page design calls the column (../pages/order-pages.design.ts, receipt-pages.design.ts, return-page.design.ts). */
type ExtraColumn = { id: string; header: string; cell: (line: PurchaseLine) => string }

/** ST2a: free quantity and discount columns of order / receipt lines. */
const discountColumns = (t: AdminTranslate): ExtraColumn[] => [
  { id: 'free_quantity', header: t('purchasing.lines.freeQty'), cell: (l) => trimDecimal(l.bonus_quantity ?? '0') || '0' },
  { id: 'discount', header: t('purchasing.lines.discountPercent'), cell: (l) => trimDecimal(l.discount_percent ?? '0') || '0' },
]

/** SC8: "10 Carton × 24 = 240 pcs" for a line entered in a pack; null in pieces. */
function packSummary(t: AdminTranslate, l: Pick<PurchaseLine, 'pack_quantity' | 'units_per_pack' | 'pack_name' | 'quantity' | 'variant'>): string | null {
  if (!l.pack_quantity || !l.units_per_pack) return null
  return `${trimDecimal(l.pack_quantity)} ${l.pack_name || t('purchasing.lines.pack')} × ${trimDecimal(l.units_per_pack)} = ${trimDecimal(l.quantity)} ${l.variant?.unit_code ?? t('purchasing.lines.pcs')}`
}

/** Read-only lines and server-computed totals of a purchase document. */
export function DocumentLinesTable({ lines, currency, subtotal, taxTotal, total, extra, discounts, billDiscount }: {
  lines: PurchaseLine[]
  currency: string
  subtotal: string
  taxTotal: string
  total: string
  extra?: ExtraColumn | ExtraColumn[]
  /** Show the free quantity and discount % of each line (ST2a). */
  discounts?: boolean
  /** SC4b receipts: the whole-bill discount, already spread into the line values. */
  billDiscount?: { label: string; amount: string } | null
}) {
  const { t, money: formatMoney } = useI18n()
  const extras = [...(discounts ? discountColumns(t) : []), ...(extra === undefined ? [] : Array.isArray(extra) ? extra : [extra])]
  const span = 4 + extras.length
  // The columns the words before a total stand under.
  const across = ['product', 'quantity', ...extras.map((x) => x.id), 'unit_cost', 'tax']
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead column="product">{t('purchasing.lines.product')}</TableHead>
            <TableHead column="quantity" className="text-right">{t('purchasing.lines.qty')}</TableHead>
            {extras.map((x) => <TableHead key={x.header} column={x.id} className="text-right">{x.header}</TableHead>)}
            <TableHead column="unit_cost" className="text-right">{t('purchasing.lines.unitCost')}</TableHead>
            <TableHead column="tax" className="hidden text-right sm:table-cell">{t('purchasing.lines.tax')}</TableHead>
            <TableHead column="total" className="text-right">{t('purchasing.lines.total')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((l) => (
            <TableRow key={l.id}>
              <TableCell column="product">
                <div className="font-medium">{variantLabel(l.variant)}</div>
                <div className="font-mono text-xs text-muted-foreground">{l.variant?.sku}{l.batch && t('purchasing.lines.batch', { batch: l.batch.batch_number })}</div>
              </TableCell>
              <TableCell column="quantity" className="text-right font-mono">
                {trimDecimal(l.quantity)} {l.variant?.unit_code}
                {packSummary(t, l) && <div className="text-xs text-muted-foreground">{packSummary(t, l)}</div>}
              </TableCell>
              {extras.map((x) => <TableCell key={x.header} column={x.id} className="text-right font-mono">{x.cell(l)}</TableCell>)}
              <TableCell column="unit_cost" className="text-right font-mono">
                {formatMoney(l.unit_cost, undefined, 2)}
                {l.pack_unit_cost && l.units_per_pack && <div className="text-xs text-muted-foreground">{formatMoney(l.pack_unit_cost, undefined, 2)} / {(l.pack_name || t('purchasing.lines.pack')).toLowerCase()}</div>}
              </TableCell>
              <TableCell column="tax" className="hidden text-right font-mono sm:table-cell">{formatMoney(l.line_tax)} <span className="text-xs text-muted-foreground">({trimDecimal(l.tax_rate)}%)</span></TableCell>
              <TableCell column="total" className="text-right font-mono">{formatMoney(l.line_total)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          {billDiscount && (
            <TableRow aria-label={t('purchasing.lines.billDiscount')}>
              <TableCell colSpan={span} columns={across} className="text-right">{billDiscount.label} <span className="text-xs text-muted-foreground">{t('purchasing.lines.spread')}</span></TableCell>
              <TableCell column="total" className="text-right font-mono">−{formatMoney(billDiscount.amount)}</TableCell>
            </TableRow>
          )}
          <TableRow><TableCell colSpan={span} columns={across} className="text-right">{t('purchasing.lines.subtotal')}</TableCell><TableCell column="total" className="text-right font-mono">{formatMoney(subtotal)}</TableCell></TableRow>
          <TableRow><TableCell colSpan={span} columns={across} className="text-right">{t('purchasing.lines.tax')}</TableCell><TableCell column="total" className="text-right font-mono">{formatMoney(taxTotal)}</TableCell></TableRow>
          <TableRow><TableCell colSpan={span} columns={across} className="text-right font-semibold">{t('purchasing.lines.total')}</TableCell><TableCell column="total" className="text-right font-mono font-semibold">{formatMoney(total, currency)}</TableCell></TableRow>
        </TableFooter>
      </Table>
    </div>
  )
}

/** Label of the ST2a effective cost (what each unit in stock cost); on screen: t('purchasing.lines.effectiveCost'). */
export const EFFECTIVE_COST_LABEL = 'Cost per unit after discount and free goods'

/**
 * ST2a: live totals of the lines being edited, by the server's rule (PurchaseTotals): line
 * subtotal = quantity × unit cost less the discount, rounded once; tax on that subtotal (an empty
 * tax % uses the product's rate). Preview only — the server recomputes everything.
 */
export function LinesTotalsPreview<T extends LinesForm>({ control, currency, effectiveCost, unpricedNote, billDiscount, priceCheck, accepted }: {
  control: Control<T>
  currency?: string
  /** Show the cost per unit after discount and free goods (receipts). */
  effectiveCost?: boolean
  /** Shown when a line has no cost yet (e.g. the server prices it). */
  unpricedNote?: string
  /** SC4b receipts: the whole-bill discount, spread over the lines before VAT. */
  billDiscount?: BillDiscount
  /** SC4b receipts against an order: PO line id → ordered net unit cost, and the tolerance %. */
  priceCheck?: { ordered: Record<string, string>; tolerance: string }
  /** SC5 receipts: value the accepted quantity only (delivered − rejected). */
  accepted?: boolean
}) {
  const { t, money: formatMoney } = useI18n()
  const watched = useWatch({ control: control as unknown as Control<LinesForm>, name: 'lines' }) ?? []
  const lines = accepted ? watched.map(withAcceptedQuantity) : watched
  const nets = lines.map((l) => lineSubtotal(l.quantity ?? '', l.unit_cost ?? '', l.discount_percent ?? ''))
  const bill = previewBillDiscount(billDiscount, nets)
  const checks = priceCheck ? priceChecks(lines.map((l) => ({ ...l, unit_cost: l.unit_cost ?? '' })), priceCheck.ordered) : []
  const rows = lines.map((l, i) => {
    const priced = (l.unit_cost ?? '').trim() !== ''
    const share = bill.shares[i] ?? '0.00'
    const subtotal = share === '0.00' ? (nets[i] as string) : subtractDecimal(nets[i] as string, share, 2)
    const tax = lineTax(subtotal, (l.tax_rate ?? '').trim() || l.variant?.tax_rate || '0')
    const effective = effectiveUnitCost(l.quantity ?? '', l.unit_cost ?? '', l.discount_percent ?? '', l.bonus_quantity ?? '', share)
    return { name: l.variant?.label, priced, subtotal, tax, total: sumMoney([subtotal, tax]), effective, check: checks[i] ?? null }
  })
  const discounted = bill.amount !== null && bill.problem === null && !isZeroDecimal(bill.amount)
  const subtotal = sumMoney(discounted ? nets : rows.map((r) => r.subtotal))
  const tax = sumMoney(rows.map((r) => r.tax))
  const span = (effectiveCost ? 4 : 3) + (priceCheck ? 1 : 0)

  return (
    <section aria-label={t('purchasing.lines.totalsPreview')} className="mt-4 flex flex-col gap-2">
      <div className="overflow-x-auto rounded-md border">
        <Table aria-label={t('purchasing.lines.lineTotals')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('purchasing.lines.product')}</TableHead>
              {priceCheck && <TableHead className="text-right">{t('purchasing.lines.orderedPrice')}</TableHead>}
              <TableHead className="hidden text-right sm:table-cell">{t('purchasing.lines.afterDiscount')}</TableHead>
              <TableHead className="hidden text-right sm:table-cell">{t('purchasing.lines.tax')}</TableHead>
              {effectiveCost && <TableHead className="text-right">{t('purchasing.lines.effectiveCost')}</TableHead>}
              <TableHead className="text-right">{t('purchasing.lines.total')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r, i) => (
              <TableRow key={i} aria-label={r.name ?? t('purchasing.receipt.line', { n: i + 1 })}>
                <TableCell className="font-medium">{r.name ?? t('purchasing.receipt.line', { n: i + 1 })}</TableCell>
                {priceCheck && (
                  <TableCell className="text-right font-mono" data-testid={`ordered-price-${i}`}>
                    {r.check ? formatMoney(r.check.ordered, undefined, 4) : '—'}
                    {r.check && isOverTolerance(r.check.variance_percent, priceCheck.tolerance) && (
                      <Badge variant="destructive" className="ml-2">{t('purchasing.lines.overOrder', { variance: formatVariance(r.check.variance_percent) })}</Badge>
                    )}
                  </TableCell>
                )}
                <TableCell className="hidden text-right font-mono sm:table-cell">{r.priced ? formatMoney(r.subtotal) : '—'}</TableCell>
                <TableCell className="hidden text-right font-mono sm:table-cell">{r.priced ? formatMoney(r.tax) : '—'}</TableCell>
                {effectiveCost && <TableCell className="text-right font-mono" data-testid={`effective-cost-${i}`}>{r.priced && r.effective ? formatMoney(r.effective, undefined, 4) : '—'}</TableCell>}
                <TableCell className="text-right font-mono">{r.priced ? formatMoney(r.total) : '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow><TableCell colSpan={span} className="text-right">{t('purchasing.lines.subtotal')}</TableCell><TableCell className="text-right font-mono">{formatMoney(subtotal)}</TableCell></TableRow>
            {discounted && (
              <TableRow>
                <TableCell colSpan={span} className="text-right">{billDiscount?.type === 'percent' ? t('purchasing.receipt.billDiscountPercent', { value: trimDecimal(billDiscount.value) }) : t('purchasing.lines.billDiscount')}</TableCell>
                <TableCell className="text-right font-mono" aria-label={t('purchasing.lines.previewedBillDiscount')}>−{formatMoney(bill.amount)}</TableCell>
              </TableRow>
            )}
            <TableRow><TableCell colSpan={span} className="text-right">{t('purchasing.lines.tax')}</TableCell><TableCell className="text-right font-mono">{formatMoney(tax)}</TableCell></TableRow>
            <TableRow>
              <TableCell colSpan={span} className="text-right font-semibold">{t('purchasing.lines.total')}</TableCell>
              <TableCell className="text-right font-mono font-semibold" aria-label={t('purchasing.lines.previewedTotal')}>{formatMoney(sumMoney([...rows.map((r) => r.subtotal), tax]), currency)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>
      {unpricedNote && rows.some((r) => !r.priced) && <p className="text-xs text-muted-foreground">{unpricedNote}</p>}
    </section>
  )
}

import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { addDecimal, compareDecimal, formatMoney, isZeroDecimal, subtractDecimal, sumDecimals, trimDecimal } from '@/lib/money'
import { cn } from '@/lib/utils'
import { lineLabel, type Mushak, type Sale, type SaleExchange, type SaleLine } from '@/features/sales/api'
import type { ReceiptFormat } from '@/features/sales/receipt-formats'
import { receiptLanguage, receiptText, type ReceiptLanguage, type ReceiptText, pointsBalanceText, previousDue, showPoints } from '@/features/sales/receipt-text'

/** POS1a: the line was sold below or above its list price (changed at the till). */
const priceChanged = (l: SaleLine): l is SaleLine & { list_price: string } =>
  l.price_source === 'override' && l.list_price != null && compareDecimal(l.list_price, l.unit_price) !== 0

const PAGE: Record<ReceiptFormat, string> = {
  '58mm': '@page { size: 58mm auto; margin: 0 }',
  '80mm': '@page { size: 80mm auto; margin: 0 }',
  a4: '@page { size: A4; margin: 15mm }',
}

/**
 * The customer's receipt / invoice. Thermal formats are a single narrow column in a
 * monospace font; A4 is a regular invoice. Shown on screen too (preview), so it uses
 * plain colors that print well. BN4: printed in the store's receipt language, not the screen's.
 */
/** `copy` (BR1): a reprint — the receipt says "COPY". */
export function Receipt({ sale, format, copy = false }: { sale: Sale; format: ReceiptFormat; copy?: boolean }) {
  const thermal = format !== 'a4'
  const text = receiptText(receiptLanguage(sale.receipt))
  const { t } = text
  const c = sale.currency
  const branch = sale.receipt.branch
  const discount = addDecimal(sale.item_discount_total, sale.invoice_discount_total, 2)
  const payments = sale.payments.filter((p) => p.kind === 'payment')
  const owed = previousDue(sale)
  // VAT1: the Mushak-6.3 block, present only when the shop has a BIN.
  const mushak = sale.mushak ?? null
  const bin = sale.receipt.tax_number?.trim() || mushak?.seller.bin || null
  // Only a seller with a BIN issues a tax invoice; without one the document is a plain receipt.
  const taxInvoice = (sale.receipt.is_tax_invoice ?? true) && !!bin
  // On A4 the 6.3 table and totals replace the plain line table and totals; the rest stays.
  const mushakA4 = mushak && !thermal ? mushak : null

  return (
    <div
      className={cn(
        'bg-white text-black',
        thermal ? 'font-mono text-[11px] leading-snug' : 'p-2 text-sm',
        format === '58mm' && 'w-[48mm] px-[2mm] py-[3mm]',
        format === '80mm' && 'w-[72mm] px-[3mm] py-[4mm]',
      )}
      data-testid="receipt"
    >
      <div className={cn('text-center', !thermal && 'mb-4')}>
        <div className={cn('font-bold', thermal ? 'text-[13px]' : 'text-xl')}>{sale.receipt.organization_name}</div>
        {bin && <div>{t('bin', { bin })}</div>}
        {branch && <div>{branch.name}</div>}
        {branch?.address && <div className="whitespace-pre-line">{branch.address}</div>}
        {branch?.phone && <div>{t('tel', { phone: branch.phone })}</div>}
        {sale.receipt.header && <div className="mt-1 whitespace-pre-line">{sale.receipt.header}</div>}
      </div>

      <Rule thermal={thermal} />
      <div className={cn(!thermal && 'mb-3 grid grid-cols-2 gap-1')}>
        {mushak && thermal && <div className="font-bold">{t('mushak')}</div>}
        <div>{taxInvoice ? t('taxInvoice') : t('receipt')}: <b>{sale.number}</b></div>
        <div>{text.date(sale.sold_at, sale.receipt.timezone)}</div>
        {sale.cashier?.name && <div>{t('cashier', { name: sale.cashier.name })}</div>}
        <div>{t('customer', { name: sale.customer ? `${sale.customer.name}${sale.customer.phone ? ` (${sale.customer.phone})` : ''}` : t('walkIn') })}</div>
        {thermal && mushak?.buyer.bin && <div>{t('buyerBin', { bin: mushak.buyer.bin })}</div>}
      </div>
      {sale.status === 'cancelled' && <div className="my-1 border border-black text-center font-bold">{t('cancelled')}</div>}
      {copy && <div className="my-1 border border-black text-center font-bold" data-testid="copy-banner">{t('copy')}</div>}
      <Rule thermal={thermal} />

      {/* POS1c: the items brought back, then the new items under their own heading. */}
      {sale.exchange && (
        <>
          <ExchangeSection exchange={sale.exchange} thermal={thermal} currency={c} text={text} />
          <Rule thermal={thermal} />
          <div className={cn('font-bold', !thermal && 'mb-1')}>{t('newItems')}</div>
        </>
      )}

      {mushakA4 ? (
        <MushakInvoice mushak={mushakA4} timeZone={sale.receipt.timezone} cancelled={mushakA4.cancelled === true || sale.status === 'cancelled'} language={text.language} />
      ) : thermal ? (
        <div className="flex flex-col gap-1">
          {sale.lines.map((l) => (
            <div key={l.id}>
              <div>{lineLabel(l)}</div>
              <div className="flex justify-between">
                <span>{trimDecimal(l.quantity)}{l.unit_code ? ` ${l.unit_code}` : ''} × {priceChanged(l) && <><s>{formatMoney(l.list_price)}</s> </>}{formatMoney(l.unit_price)}</span>
                <span>{formatMoney(l.line_total)}</span>
              </div>
              {priceChanged(l) && l.price_approved_by?.name && <div>  {t('priceApprovedLine', { name: l.price_approved_by.name })}</div>}
              {!isZeroDecimal(l.discount_amount) && <div className="flex justify-between"><span>  {l.promotion ? l.promotion.name : t('lineDiscount')}</span><span>-{formatMoney(l.discount_amount)}</span></div>}
              {mushak && <div className="flex justify-between"><span>  {mushak.prices_include_tax ? t('inclVat') : t('vat')} {trimDecimal(l.tax_rate)}%</span><span>{formatMoney(l.tax_amount)}</span></div>}
              {l.serials.length > 0 && <div>  {t('serials')}: {l.serials.join(', ')}</div>}
              {l.batches.map((b) => <div key={`${b.batch_number}`}>  {t('batch', { number: b.batch_number ?? '' })}{b.expires_on ? ` ${t('exp', { date: b.expires_on })}` : ''}</div>)}
            </div>
          ))}
        </div>
      ) : (
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-black">
              <th className="py-1">{t('item')}</th>
              <th className="py-1 text-right">{t('qty')}</th>
              <th className="py-1 text-right">{t('price')}</th>
              <th className="py-1 text-right">{t('discount')}</th>
              <th className="py-1 text-right">{t('tax')}</th>
              <th className="py-1 text-right">{t('amount')}</th>
            </tr>
          </thead>
          <tbody>
            {sale.lines.map((l) => (
              <tr key={l.id} className="border-b border-gray-300 align-top">
                <td className="py-1">
                  {lineLabel(l)}
                  <div className="text-xs text-gray-600">{l.sku}{l.serials.length > 0 && ` · ${t('serials')} ${l.serials.join(', ')}`}{l.batches.map((b) => ` · ${t('batch', { number: b.batch_number ?? '' })}`).join('')}</div>
                  {l.promotion && <div className="text-xs text-gray-600">{t('offer', { name: l.promotion.name })}</div>}
                  {priceChanged(l) && l.price_approved_by?.name && <div className="text-xs text-gray-600">{t('priceApproved', { name: l.price_approved_by.name })}</div>}
                </td>
                <td className="py-1 text-right">{trimDecimal(l.quantity)} {l.unit_code}</td>
                <td className="py-1 text-right">
                  {priceChanged(l) && <div className="text-xs text-gray-600"><s>{formatMoney(l.list_price)}</s></div>}
                  {formatMoney(l.unit_price)}
                </td>
                <td className="py-1 text-right">{isZeroDecimal(l.discount_amount) ? '—' : formatMoney(l.discount_amount)}</td>
                <td className="py-1 text-right">{trimDecimal(l.tax_rate)}%</td>
                <td className="py-1 text-right">{formatMoney(l.line_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <Rule thermal={thermal} />
      <div className={cn('flex flex-col', !thermal && 'ml-auto w-72 gap-0.5')}>
        {!mushakA4 && (
          <>
            <Row label={t('subtotal')} value={formatMoney(sale.subtotal)} />
            {!isZeroDecimal(discount) && <Row label={t('discount')} value={`-${formatMoney(discount)}`} />}
            {/* POS1a: the offers inside the discount above, and the coupon. */}
            {(sale.promotions ?? []).filter((p) => !isZeroDecimal(p.amount)).map((p, i) => (
              <Row key={`${p.name}-${i}`} label={`  ${t('inclPromotion', { name: p.name })}`} value={`-${formatMoney(p.amount)}`} />
            ))}
            {sale.coupon_code && <Row label={t('coupon')} value={sale.coupon_code} />}
            <Row label={sale.tax_mode === 'inclusive' ? t('taxIncluded') : t('tax')} value={formatMoney(sale.tax_total)} />
            <Row label={t('total')} value={formatMoney(sale.total, c)} bold />
          </>
        )}
        {payments.map((p) => {
          // POS1b: a gift card row's reference names the card ("Gift card ••••1234").
          const { label, reference } = text.paymentRow(p)
          return <Row key={p.id} label={`${label}${reference ? ` (${reference})` : ''}`} value={formatMoney(p.tendered ?? p.amount)} />
        })}
        {!isZeroDecimal(sale.change_total) && <Row label={t('change')} value={formatMoney(sale.change_total)} />}
        {!isZeroDecimal(sale.due_total) && <Row label={t('balanceDue')} value={formatMoney(sale.due_total, c)} bold />}
        {!isZeroDecimal(sale.due_total) && sale.due_date && <Row label={t('payBy')} value={sale.due_date} />}
        {/* CT2: what was owed before this sale, and altogether. */}
        {owed?.before && <Row label={t('previousDue')} value={formatMoney(owed.before, c)} />}
        {owed && <Row label={t('totalDue')} value={formatMoney(owed.total, c)} bold />}
        {sale.savings_total && compareDecimal(sale.savings_total, '0') > 0 && <Row label={t('youSaved')} value={formatMoney(sale.savings_total, c)} bold />}
        {/* POS1b: what the customer still has to spend after this sale. */}
        {sale.customer && sale.receipt.customer_store_credit_balance != null
          && (!isZeroDecimal(sale.receipt.customer_store_credit_balance) || payments.some((p) => p.method === 'store_credit')) && <Row label={t('storeCreditLeft')} value={formatMoney(sale.receipt.customer_store_credit_balance, c)} />}
        {/* LOY2: points earned on this sale and the balance (with the tier), when there is anything to say. */}
        {sale.customer && showPoints(sale.receipt.loyalty, payments) && (
          <>
            <Row label={t('pointsEarned')} value={String(sale.receipt.loyalty!.earned)} />
            <Row label={t('pointsBalance')} value={pointsBalanceText(sale.receipt.loyalty!)} />
            {sale.receipt.loyalty!.expiring && <Row label={t('pointsExpiring', { date: sale.receipt.loyalty!.expiring.by })} value={String(sale.receipt.loyalty!.expiring.points)} />}
          </>
        )}
      </div>
      <Rule thermal={thermal} />
      <div className="text-center">
        {sale.receipt.footer ? <div className="whitespace-pre-line">{sale.receipt.footer}</div> : <div>{t('thanks')}</div>}
      </div>
    </div>
  )
}

/**
 * POS1c: "Exchange for INV-… (RET-…)" with the returned items as negative amounts and the value
 * that paid this sale. When part of the return went against what the customer still owed on the old
 * invoice, that part is shown; when the value was more than this sale, the difference given back.
 */
function ExchangeSection({ exchange, thermal, currency, text: { t } }: { exchange: SaleExchange; thermal: boolean; currency: string; text: ReceiptText }) {
  const returned = sumDecimals(exchange.lines.map((l) => l.line_total))
  const owed = subtractDecimal(returned, exchange.value, 2)
  const refunded = subtractDecimal(exchange.value, exchange.applied, 2)
  return (
    <div className={cn('flex flex-col', !thermal && 'mb-3 w-full gap-0.5')} data-testid="receipt-exchange">
      <div className="font-bold">{t('exchangeFor', { sale: exchange.original_sale_number, return: exchange.return_number })}</div>
      {exchange.lines.map((l, i) => (
        <Row key={i} label={`${trimDecimal(l.quantity)} × ${lineLabel(l)}`} value={`-${formatMoney(l.line_total)}`} />
      ))}
      {compareDecimal(owed, '0') > 0 && <Row label={t('againstOwed')} value={formatMoney(owed)} />}
      <Row label={t('returnedValue')} value={`-${formatMoney(exchange.value, currency)}`} bold />
      {compareDecimal(refunded, '0') > 0 && <Row label={t('refunded')} value={formatMoney(refunded, currency)} />}
    </div>
  )
}

/**
 * VAT1: the Mushak-6.3 tax invoice on A4 — seller and buyer with their BINs, invoice number and
 * time of issue, the lines (value excl. VAT, SD, VAT rate, VAT, total), totals and a signature line.
 * Every figure is the server's (stored line snapshots); nothing is computed here. Shared with the
 * web order print page (English there; a sale receipt passes its receipt language, BN4).
 */
export function MushakInvoice({ mushak, timeZone, cancelled = false, language = 'en' }: { mushak: Mushak; timeZone: string | null | undefined; cancelled?: boolean; language?: ReceiptLanguage }) {
  const totals = mushak.totals
  const text = receiptText(language)
  const { t } = text
  return (
    <div className="relative flex flex-col gap-4" data-testid="mushak-invoice">
      {cancelled && (
        <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 -rotate-12 border-4 border-red-700 px-6 py-1 text-3xl font-bold tracking-widest text-red-700 uppercase opacity-80" data-testid="cancelled-stamp">
          {t('mushakCancelled')}
        </div>
      )}
      <div className="text-center text-lg font-bold">{t('mushakTitle')}</div>
      <div className="grid grid-cols-2 gap-4">
        <div data-testid="mushak-seller">
          <div className="text-xs font-semibold text-gray-600 uppercase">{t('seller')}</div>
          <div className="font-bold">{mushak.seller.name}</div>
          <div>{t('bin', { bin: mushak.seller.bin })}</div>
          {mushak.seller.address && <div className="whitespace-pre-line">{mushak.seller.address}</div>}
        </div>
        <div data-testid="mushak-buyer">
          <div className="text-xs font-semibold text-gray-600 uppercase">{t('buyer')}</div>
          <div className="font-bold">{mushak.buyer.name}</div>
          <div>{t('bin', { bin: mushak.buyer.bin ?? '—' })}</div>
          {mushak.buyer.address && <div className="whitespace-pre-line">{mushak.buyer.address}</div>}
        </div>
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        <div>{t('invoiceNo')} <b>{mushak.invoice_number}</b></div>
        <div>{t('issuedAt', { at: text.date(mushak.issued_at, timeZone) })}</div>
      </div>
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-y border-black">
            <th className="py-1 pr-1">{t('description')}</th>
            <th className="py-1 pr-1">{t('unit')}</th>
            <th className="py-1 pr-1 text-right">{t('qty')}</th>
            <th className="py-1 pr-1 text-right">{t('unitPrice')}</th>
            <th className="py-1 pr-1 text-right">{t('value')}</th>
            <th className="py-1 pr-1 text-right">{t('sd')}</th>
            <th className="py-1 pr-1 text-right">{t('vatRate')}</th>
            <th className="py-1 pr-1 text-right">{t('vat')}</th>
            <th className="py-1 text-right">{t('mushakTotal')}</th>
          </tr>
        </thead>
        <tbody>
          {mushak.lines.map((l, i) => (
            <tr key={i} className="border-b border-gray-300 align-top">
              <td className="py-1 pr-1">{l.description}</td>
              <td className="py-1 pr-1">{l.unit ?? ''}</td>
              <td className="py-1 pr-1 text-right">{trimDecimal(l.quantity)}</td>
              <td className="py-1 pr-1 text-right">{formatMoney(l.unit_price)}</td>
              <td className="py-1 pr-1 text-right">{formatMoney(l.value)}</td>
              <td className="py-1 pr-1 text-right">{formatMoney(l.sd_amount)}</td>
              <td className="py-1 pr-1 text-right">{trimDecimal(l.vat_rate)}%</td>
              <td className="py-1 pr-1 text-right">{formatMoney(l.vat_amount)}</td>
              <td className="py-1 text-right">{formatMoney(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ml-auto flex w-72 flex-col gap-0.5" data-testid="mushak-totals">
        <Row label={t('valueExclVat')} value={formatMoney(totals.value)} />
        <Row label={t('supplementaryDuty')} value={formatMoney(totals.sd)} />
        <Row label={mushak.prices_include_tax ? t('vatIncluded') : t('vat')} value={formatMoney(totals.vat)} />
        <Row label={t('mushakTotal')} value={formatMoney(totals.total)} bold />
      </div>
      <div className="mt-12 ml-auto w-56 border-t border-black pt-1 text-center">{t('signature')}</div>
    </div>
  )
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={cn('flex justify-between gap-2', bold && 'font-bold')}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  )
}

function Rule({ thermal }: { thermal: boolean }) {
  return thermal ? <div className="my-1 border-t border-dashed border-black" /> : <div className="my-2 border-t border-gray-400" />
}

/**
 * Prints a receipt: renders it into a print-only portal, sets the page size for the format
 * and opens the browser's print dialog (pick the receipt printer there; cash drawers that
 * are wired to the printer open with the print job when the driver is set to do so).
 */
export function ReceiptPrinter({ sale, format, copy = false, onDone }: { sale: Sale; format: ReceiptFormat; copy?: boolean; onDone: () => void }) {
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      window.print()
      onDone()
    })
    return () => cancelAnimationFrame(frame)
  }, [onDone])

  return createPortal(
    <div className="print-root">
      <style>{PAGE[format]}</style>
      <Receipt sale={sale} format={format} copy={copy} />
    </div>,
    document.body,
  )
}

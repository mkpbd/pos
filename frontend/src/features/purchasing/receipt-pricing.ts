/**
 * SC4b: whole-bill discount and the receipt ↔ purchase order price check, previewed on the
 * receipt form by the server's rules (the server recomputes and decides):
 *
 * - the bill discount (an amount, or a % of the lines' net total) is spread over the lines pro rata
 *   by each line's net value after the line discount, excluding VAT, rounded half away from zero to
 *   2 decimals; the rounding remainder goes to the largest line, so the shares sum exactly;
 * - each line's VAT is then on its discounted value;
 * - ordered net = PO unit cost × (1 − PO discount %), received net = receipt unit cost × (1 −
 *   receipt discount %) (before the bill discount), both at 4 decimals; variance % = (received −
 *   ordered) ÷ ordered × 100 at 2 decimals; a line is over tolerance when the variance is above
 *   +tolerance (a lower price is fine).
 *
 * Decimal strings are scaled to bigints — never binary floats.
 */

import { translate } from '@/i18n/use-i18n'

export type BillDiscountType = 'amount' | 'percent'
export type BillDiscount = { type: BillDiscountType; value: string }

/** Default tolerance (the server's default) while the settings are unavailable. */
export const DEFAULT_PRICE_TOLERANCE = '2.00'

const DECIMAL = /^\d{1,16}(\.\d+)?$/

function toScaled(value: string | null | undefined, scale: number): bigint | null {
  const v = (value ?? '').trim()
  if (!DECIMAL.test(v)) return null
  const [integer = '0', fraction = ''] = v.split('.')
  return BigInt((integer || '0') + (fraction + '0'.repeat(scale)).slice(0, scale))
}

function fromScaled(value: bigint, scale: number): string {
  const negative = value < 0n
  const digits = (negative ? -value : value).toString().padStart(scale + 1, '0')
  const body = scale > 0 ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits
  return negative ? `-${body}` : body
}

/** a ÷ b rounded half away from zero (b > 0, a of any sign). */
function divideRounded(a: bigint, b: bigint): bigint {
  return a < 0n ? -((2n * -a + b) / (2n * b)) : (2n * a + b) / (2n * b)
}

/**
 * The bill discount amount (2 decimals) on lines worth `netTotal`; null when no discount is
 * entered or it is not a valid number.
 */
export function billDiscountAmount(discount: BillDiscount, netTotal: string): string | null {
  const value = discount.value.trim()
  if (value === '') return null
  if (discount.type === 'amount') {
    const amount = toScaled(value, 2)
    return amount === null ? null : fromScaled(amount, 2)
  }
  const percent = toScaled(value, 4)
  const net = toScaled(netTotal, 2)
  if (percent === null || net === null) return null
  // net (scale 2) × percent (scale 4) ÷ 100 → scale 2.
  return fromScaled(divideRounded(net * percent, 1_000_000n), 2)
}

/** Spread `amount` over the lines' net values; all zero when there is nothing to spread over. */
export function allocateBillDiscount(amount: string, nets: string[]): string[] {
  const cents = toScaled(amount, 2) ?? 0n
  const values = nets.map((n) => toScaled(n, 2) ?? 0n)
  const total = values.reduce((sum, v) => sum + v, 0n)
  if (total === 0n || cents === 0n) return nets.map(() => '0.00')
  const shares = values.map((v) => divideRounded(cents * v, total))
  const largest = values.reduce((best, v, i) => (v > (values[best] as bigint) ? i : best), 0)
  shares[largest] = (shares[largest] as bigint) + cents - shares.reduce((sum, s) => sum + s, 0n)
  return shares.map((s) => fromScaled(s, 2))
}

export type BillDiscountPreview = {
  /** The discount amount, or null when none is entered. */
  amount: string | null
  /** Each line's share (all "0.00" without a discount). */
  shares: string[]
  /** Why the discount cannot be applied, or null. */
  problem: string | null
}

/** The bill discount over lines worth `nets` (2-decimal values after the line discount, excl. VAT). */
export function previewBillDiscount(discount: BillDiscount | undefined, nets: string[]): BillDiscountPreview {
  const zero = nets.map(() => '0.00')
  if (!discount || discount.value.trim() === '') return { amount: null, shares: zero, problem: null }
  const total = nets.reduce((sum, n) => sum + (toScaled(n, 2) ?? 0n), 0n)
  const amount = billDiscountAmount(discount, fromScaled(total, 2))
  if (amount === null) return { amount: null, shares: zero, problem: translate('purchasing.validation.discountNumber') }
  if (discount.type === 'percent' && (toScaled(discount.value, 4) ?? 0n) > 1_000_000n) return { amount, shares: zero, problem: 'A percentage up to 100.' }
  if ((toScaled(amount, 2) ?? 0n) > total) return { amount, shares: zero, problem: "The bill discount is more than the lines' net total." }
  return { amount, shares: allocateBillDiscount(amount, nets), problem: null }
}

/** Unit cost less the line discount %, at 4 decimals; null when invalid. */
export function netUnitCost(unitCost: string | null | undefined, discountPercent?: string | null): string | null {
  const cost = toScaled(unitCost, 4)
  const discount = (discountPercent ?? '').trim() === '' ? 0n : toScaled(discountPercent, 4)
  if (cost === null || discount === null || discount > 1_000_000n) return null
  return fromScaled(divideRounded(cost * (1_000_000n - discount), 1_000_000n), 4)
}

/** (received − ordered) ÷ ordered × 100 at 2 decimals; null when either is invalid or ordered is 0. */
export function priceVariancePercent(ordered: string, received: string): string | null {
  const o = toScaled(ordered, 4)
  const r = toScaled(received, 4)
  if (o === null || r === null || o === 0n) return null
  return fromScaled(divideRounded((r - o) * 10_000n, o), 2)
}

/** True when `variance` is above +`tolerance` (both decimal strings). */
export function isOverTolerance(variance: string | null, tolerance: string): boolean {
  if (variance === null || variance.startsWith('-')) return false
  const v = toScaled(variance, 2)
  const t = toScaled(tolerance, 2) ?? 0n
  return v !== null && v > t
}

export type VarianceLine = { line: number; product: string; ordered: string; received: string; variance_percent: string }

type CheckedLine = { variant: { label?: string } | null; unit_cost: string; discount_percent?: string; source_line_id?: string }

/**
 * The price check of a receipt's lines against the order: per line (by index) the ordered net,
 * the received net and the variance, or null for lines without an order line / usable price.
 * `ordered` maps purchase order line id → ordered net unit cost.
 */
export function priceChecks(lines: CheckedLine[], ordered: Record<string, string>): (VarianceLine | null)[] {
  return lines.map((l, i) => {
    const orderedNet = l.source_line_id ? ordered[l.source_line_id] : undefined
    const received = netUnitCost(l.unit_cost, l.discount_percent)
    if (orderedNet === undefined || received === null) return null
    const variance = priceVariancePercent(orderedNet, received)
    return variance === null ? null : { line: i, product: l.variant?.label ?? translate('purchasing.receipt.line', { n: i + 1 }), ordered: orderedNet, received, variance_percent: variance }
  })
}

/** Lines priced above the order by more than the tolerance. */
export function overToleranceLines(lines: CheckedLine[], ordered: Record<string, string>, tolerance: string): VarianceLine[] {
  return priceChecks(lines, ordered).filter((c): c is VarianceLine => c !== null && isOverTolerance(c.variance_percent, tolerance))
}

/** "+3.50 %" / "−1.25 %" for a variance. */
export function formatVariance(variance: string): string {
  return variance.startsWith('-') ? `−${variance.slice(1)} %` : `+${variance} %`
}

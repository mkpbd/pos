/**
 * Display helpers for decimal strings from the API ("1234.50").
 *
 * Amounts are formatted by string manipulation, never via binary floats, so what the
 * user sees is exactly what the server stored. No arithmetic happens here: totals are
 * always computed on the server.
 */

/** Accepts "12", "12.5", "12.50" (non-negative, at most `decimals` places). */
export function decimalPattern(decimals: number): RegExp {
  return new RegExp(`^\\d{1,16}(\\.\\d{1,${decimals}})?$`)
}

export const MONEY_PATTERN = decimalPattern(2)

/** Groups an integer string with thousands separators: "1234567" → "1,234,567". */
function groupThousands(integer: string): string {
  return integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/**
 * "1234.5" → "1,234.50" (or "BDT 1,234.50" with a currency). Invalid input is returned unchanged.
 */
export function formatMoney(amount: string | null | undefined, currency?: string, decimals = 2): string {
  if (amount === null || amount === undefined || amount === '') return '—'

  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(amount.trim())
  if (!match) return amount

  const [, sign = '', integer = '0', fraction = ''] = match
  const padded = (fraction + '0'.repeat(decimals)).slice(0, decimals)
  const body = `${sign}${groupThousands(integer.replace(/^0+(?=\d)/, ''))}${decimals > 0 ? `.${padded}` : ''}`

  return currency ? `${currency} ${body}` : body
}

/** Drops insignificant trailing zeros: "12.000000" → "12", "1.500" → "1.5". */
export function trimDecimal(value: string | null | undefined): string {
  if (!value) return ''
  if (!value.includes('.')) return value
  const trimmed = value.replace(/0+$/, '').replace(/\.$/, '')
  return trimmed === '' || trimmed === '-' ? '0' : trimmed
}

/**
 * Min–max range of decimal strings for display ("25.00" or "450.00 – 480.00").
 * Compares by normalised string, not float.
 */
export function formatRange(amounts: string[], currency?: string): string {
  if (amounts.length === 0) return '—'
  const sorted = [...amounts].sort(compareDecimal)
  const min = sorted[0] as string
  const max = sorted[sorted.length - 1] as string

  return compareDecimal(min, max) === 0 ? formatMoney(min, currency) : `${formatMoney(min, currency)} – ${formatMoney(max)}`
}

/** Exact comparison of non-negative decimal strings. */
export function compareDecimal(a: string, b: string): number {
  // Sign-aware (Q1): exact integer comparison at a common scale, so "-5.00" < "0" and "-10" < "-2".
  const fraction = (value: string) => value.trim().split('.')[1]?.length ?? 0
  const scale = Math.max(fraction(a), fraction(b))
  const x = toScaled(a, scale)
  const y = toScaled(b, scale)
  return x === y ? 0 : x < y ? -1 : 1
}

function toScaled(value: string, scale: number): bigint {
  const negative = value.trim().startsWith('-')
  const [integer = '0', fraction = ''] = value.trim().replace(/^-/, '').split('.')
  const digits = BigInt((integer || '0') + (fraction + '0'.repeat(scale)).slice(0, scale))
  return negative ? -digits : digits
}

function fromScaled(value: bigint, scale: number): string {
  const negative = value < 0n
  const digits = (negative ? -value : value).toString().padStart(scale + 1, '0')
  const body = scale > 0 ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits
  return negative ? `-${body}` : body
}

/** Exact a − b for decimal strings (e.g. open quantity = ordered − received). */
export function subtractDecimal(a: string, b: string, scale = 3): string {
  return fromScaled(toScaled(a, scale) - toScaled(b, scale), scale)
}


/** Exact a + b for decimal strings (cart quantities, tendered amounts). */
export function addDecimal(a: string, b: string, scale = 3): string {
  return fromScaled(toScaled(a, scale) + toScaled(b, scale), scale)
}

/** Exact `value` × a whole number (a pack's units scanned 3 times: "24" × 3 → "72.000"). */
export function timesDecimal(value: string, times: number, scale = 3): string {
  if (!Number.isSafeInteger(times)) throw new RangeError(`timesDecimal: ${times} is not a whole number`)
  return fromScaled(toScaled(value, scale) * BigInt(times), scale)
}

/** `amount` plus `percent` %, rounded half up to 2 decimals: "40" + "25" → "50.00". Non-negative input. */
export function addPercent(amount: string, percent: string): string {
  return fromScaled((toScaled(amount, 2) * (10_000n + toScaled(percent, 2)) + 5_000n) / 10_000n, 2)
}

/** How much `amount` is above `base`, in % with 2 decimals ("-10.00" when below); null when `base` is zero. */
export function percentAbove(base: string, amount: string): string | null {
  const from = toScaled(base, 2)
  if (from === 0n) return null
  const scaled = (toScaled(amount, 2) - from) * 10_000n
  return fromScaled((scaled + (scaled < 0n ? -from : from) / 2n) / from, 2)
}

/** Exact sum of decimal strings; empty or invalid entries count as zero. */
export function sumDecimals(values: string[], scale = 2): string {
  return values.reduce((sum, v) => addDecimal(sum, /^-?\d+(\.\d+)?$/.test(v.trim()) ? v.trim() : '0', scale), fromScaled(0n, scale))
}

/**
 * A total in `parts` equal shares that add up to it exactly: "20" in 5 → five "4"; "20" in 3 whole
 * units (scale 0) → "7", "7", "6" (what is left over goes to the first ones). Non-negative totals.
 */
export function splitDecimal(total: string, parts: number, scale = 3): string[] {
  if (parts < 1) return []
  const all = toScaled(total, scale)
  const share = all / BigInt(parts)
  const extra = Number(all % BigInt(parts))
  return Array.from({ length: parts }, (_, i) => trimDecimal(fromScaled(i < extra ? share + 1n : share, scale)))
}

/** True for "0", "0.00", "-0.000"… (no float parsing). */
export function isZeroDecimal(value: string | null | undefined): boolean {
  return /^-?0*(\.0*)?$/.test((value ?? '').trim())
}

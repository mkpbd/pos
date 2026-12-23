import type { ProductVariant } from '@/features/products/api'
import type { I18n } from '@/i18n/use-i18n'
import { compareDecimal, sumDecimals, trimDecimal } from '@/lib/money'

/**
 * Stock over the variants; `low` follows the server's filter (a variant at or below its reorder
 * level). Null = not stock-tracked, or the user may not see stock.
 */
export function stockOf(variants: ProductVariant[]): { total: string; state: 'out' | 'low' | null } | null {
  const tracked = variants.filter((v) => v.stock)
  if (!tracked.length) return null
  const total = sumDecimals(tracked.map((v) => v.stock!.total), 3)
  const low = tracked.some((v) => compareDecimal(v.reorder_level, '0') > 0 && compareDecimal(v.stock!.total, v.reorder_level) <= 0)
  return { total: trimDecimal(total), state: tracked.every((v) => compareDecimal(v.stock!.total, '0') <= 0) ? 'out' : low ? 'low' : null }
}

/** The lowest – highest selling price (one amount when they are equal), as `formatRange` printed it, in the current language. */
export function priceRange(amounts: string[], money: I18n['money'], currency?: string): string {
  if (amounts.length === 0) return '—'
  const sorted = [...amounts].sort(compareDecimal)
  const min = sorted[0] as string
  const max = sorted[sorted.length - 1] as string
  return compareDecimal(min, max) === 0 ? money(min, currency) : `${money(min, currency)} – ${money(max)}`
}

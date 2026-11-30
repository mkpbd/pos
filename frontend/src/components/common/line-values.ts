import type { VariantOption } from '@/components/common/variant-options'
import { trimDecimal } from '@/lib/money'

export type LineValue = {
  variant: VariantOption | null
  quantity: string
  unit_cost: string
  tax_rate: string
  batch_number: string
  expires_on: string
  batch_id: string | null
  /** Set when the line comes from another document (purchase order line, receipt line). */
  source_line_id?: string
  /** Upper bound shown to the user (e.g. open quantity on the order). */
  max_quantity?: string
  /** ST2a purchase lines: line discount % and free (bonus) units received on top of the quantity. */
  discount_percent?: string
  bonus_quantity?: string
  /** ST2d serial-tracked products: one serial number per unit (received units include the free ones). */
  serials?: string[]
  /**
   * SC8 purchase lines in packs (replaces the ST2c front-end "Pack" helper): the chosen pack
   * (product_barcodes id; '' = pieces chosen, undefined = never chosen), the number of packs and
   * the price of one pack. `quantity` and `unit_cost` always hold the derived stock-unit values.
   */
  pack_barcode_id?: string
  pack_quantity?: string
  pack_unit_cost?: string
  /** Snapshot of the chosen pack (from the variant's packs or the order line). */
  units_per_pack?: string
  pack_name?: string | null
  /** SC5 receipt lines: units rejected at the quality check (of the delivered quantity), why, and a note. */
  rejected_quantity?: string
  rejection_reason?: string
  rejection_note?: string
}

export type LinesForm = { lines: LineValue[] }

export const emptyLine = (): LineValue => ({ variant: null, quantity: '', unit_cost: '', tax_rate: '', batch_number: '', expires_on: '', batch_id: null, discount_percent: '', bonus_quantity: '' })

const DECIMAL = /^\d{1,15}(\.\d{1,4})?$/

function scaled(value: string): { n: bigint; scale: number } {
  const [i = '0', f = ''] = value.trim().split('.')
  return { n: BigInt((i || '0') + f), scale: f.length }
}

function format(n: bigint, scale: number): string {
  const digits = n.toString().padStart(scale + 1, '0')
  const body = scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits
  return body.includes('.') ? body.replace(/0+$/, '').replace(/\.$/, '') : body
}

/** Packs × units per pack, exactly ("2" × "24.000" → "48"); null when either is not a number. */
export function packQuantity(packs: string, units: string): string | null {
  if (!DECIMAL.test(packs.trim()) || !DECIMAL.test(units.trim())) return null
  const a = scaled(packs)
  const b = scaled(units)
  return format(a.n * b.n, a.scale + b.scale)
}

const QUANTITY = /^\d{1,15}(\.\d{1,3})?$/
const milli = (value: string): bigint => {
  const [i = '0', f = ''] = value.split('.')
  return BigInt((i || '0') + (f + '000').slice(0, 3))
}

/**
 * SC5: delivered − rejected, exactly ("10" − "2.5" → "7.5"; an empty rejected = all accepted);
 * null when either is not a quantity or more is rejected than delivered.
 */
export function acceptedQuantity(quantity: string, rejected: string | undefined): string | null {
  const q = quantity.trim()
  const r = (rejected ?? '').trim() || '0'
  if (!QUANTITY.test(q) || !QUANTITY.test(r)) return null
  const accepted = milli(q) - milli(r)
  return accepted < 0n ? null : format(accepted, 3)
}

/** SC5: the line with its accepted quantity in `quantity` (what stock, cost and the bill use); unchanged without a valid rejection. */
export function withAcceptedQuantity<T extends { quantity: string; rejected_quantity?: string }>(line: T): T {
  if ((line.rejected_quantity ?? '').trim() === '') return line
  const accepted = acceptedQuantity(line.quantity ?? '', line.rejected_quantity)
  return accepted === null ? line : { ...line, quantity: accepted }
}

/** Pack cost ÷ units per pack, rounded half up to 4 decimals ("100" ÷ "3" → "33.3333"); null when invalid. */
export function packUnitCost(cost: string, units: string): string | null {
  if (!DECIMAL.test(cost.trim()) || !DECIMAL.test(units.trim())) return null
  const c = scaled(cost)
  const u = scaled(units)
  if (u.n === 0n) return null
  // cost / units × 10⁴ = c.n × 10^u.scale × 10⁴ / (u.n × 10^c.scale)
  const num = c.n * 10n ** BigInt(u.scale + 4)
  const den = u.n * 10n ** BigInt(c.scale)
  return format((2n * num + den) / (2n * den), 4)
}

/** SC8: unit cost × units per pack (the price of one pack), rounded half up to 4 decimals; null when invalid. */
export function packPrice(unitCost: string, units: string): string | null {
  if (!DECIMAL.test(unitCost.trim()) || !DECIMAL.test(units.trim())) return null
  const c = scaled(unitCost)
  const u = scaled(units)
  const scale = c.scale + u.scale
  const product = c.n * u.n
  if (scale <= 4) return format(product, scale)
  const div = 10n ** BigInt(scale - 4)
  return format((2n * product + div) / (2n * div), 4)
}

/** SC8: how many packs make exactly `quantity` (at 3 decimals: 120 of 24 → "5"); null when they don't. */
export function exactPackCount(quantity: string, units: string): string | null {
  if (!QUANTITY.test(quantity.trim()) || !QUANTITY.test(units.trim())) return null
  const u = milli(units.trim())
  if (u === 0n) return null
  const n = milli(quantity.trim()) * 1000n
  return n % u === 0n ? format(n / u, 3) : null
}

export type LinePack = { id: string; units: string; pack_name: string | null }

/** SC8: the packs a line can be entered in — the variant's, plus the line's own snapshot (e.g. the order's pack). */
export function linePacks(line: Pick<LineValue, 'variant' | 'pack_barcode_id' | 'units_per_pack' | 'pack_name'> | undefined): LinePack[] {
  const packs: LinePack[] = (line?.variant?.packs ?? []).flatMap((p) => (p.id ? [{ id: p.id, units: p.units, pack_name: p.pack_name }] : []))
  const own = line?.pack_barcode_id
  if (own && line.units_per_pack && !packs.some((p) => p.id === own)) packs.push({ id: own, units: line.units_per_pack, pack_name: line.pack_name ?? null })
  return packs
}

/** SC8: true when the line is entered in a pack. */
export const inPack = (line: Pick<LineValue, 'pack_barcode_id' | 'units_per_pack'> | undefined): boolean => !!line?.pack_barcode_id && !!line.units_per_pack

/** A purchase document line's SC8 pack fields (null = pieces). */
type DocumentPack = { pack_barcode_id?: string | null; units_per_pack?: string | null; pack_name?: string | null; pack_unit_cost?: string | null; unit_cost: string }

/**
 * SC8: the line values of a document line's pack for `quantity` stock units (editing an order,
 * or receiving its open quantity); pieces when the line has no pack or the quantity is not a
 * whole number of packs (25 of a carton of 24).
 */
export function packValues(line: DocumentPack, quantity: string): Pick<LineValue, 'pack_barcode_id' | 'units_per_pack' | 'pack_name' | 'pack_quantity' | 'pack_unit_cost'> {
  if (!line.pack_barcode_id || !line.units_per_pack) return {}
  const count = exactPackCount(trimDecimal(quantity), trimDecimal(line.units_per_pack))
  if (count === null) return { pack_barcode_id: '' }
  return {
    pack_barcode_id: line.pack_barcode_id,
    units_per_pack: trimDecimal(line.units_per_pack),
    pack_name: line.pack_name ?? null,
    pack_quantity: count,
    pack_unit_cost: trimDecimal(line.pack_unit_cost ?? packPrice(trimDecimal(line.unit_cost), trimDecimal(line.units_per_pack)) ?? ''),
  }
}

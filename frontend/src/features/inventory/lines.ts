import type { FieldValues, Path, UseFormSetError } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { inPack, withAcceptedQuantity, type LineValue } from '@/components/common/line-values'
import { errorMessage } from '@/i18n/api-errors'
import { translate } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { handleFormError } from '@/lib/forms'
import { compareDecimal, decimalPattern } from '@/lib/money'

const QUANTITY = /^\d{1,15}(\.\d{1,3})?$/
const SIGNED_QUANTITY = /^-?\d{1,15}(\.\d{1,3})?$/
const COST = decimalPattern(4)

type Options = {
  signed?: boolean
  cost?: 'required' | 'optional'
  tax?: boolean
  batch?: 'in' | 'out' | 'signed'
  /** Stock count (Q1 §1): the quantity is what was counted (0 or more); batch-tracked lines name the counted batch. */
  count?: boolean
  /** ST2a purchase lines: discount % (0 to under 100) and free quantity. */
  discount?: boolean
  /** ST2d serial-tracked products: 'in' receives serials, 'out' issues in-stock ones, 'signed' decides by the quantity's sign. */
  serials?: 'in' | 'out' | 'signed'
  /** SC5 receipts: rejected quantity / reason / note per line; serials are entered for the accepted units. */
  quality?: boolean
}

const DISCOUNT = /^\d{1,2}(\.\d{1,4})?$/

/** "Whole pcs only." ("Whole units only." without a unit), in the current language. */
const wholeOnly = (unit: string | null | undefined) => (unit ? translate('inventory.lines.v.wholeUnit', { unit }) : translate('inventory.lines.v.whole'))

const variantShape = z.object({
  id: z.string(),
  label: z.string(),
  sku: z.string(),
  unit_code: z.string().nullable(),
  allow_decimal: z.boolean(),
  track_stock: z.boolean(),
  track_batches: z.boolean(),
  track_serials: z.boolean().optional(),
  purchase_price: z.string().optional(),
  tax_rate: z.string().nullable(),
})

/**
 * Client-side checks mirroring the server's line rules, for instant feedback.
 * The server validates everything again.
 */
export function linesSchema(options: Options) {
  return z
    .array(
      z.object({
        variant: variantShape.nullable(),
        quantity: z.string(),
        unit_cost: z.string(),
        tax_rate: z.string(),
        batch_number: z.string(),
        expires_on: z.string(),
        batch_id: z.string().nullable(),
        source_line_id: z.string().optional(),
        max_quantity: z.string().optional(),
        discount_percent: z.string().optional(),
        bonus_quantity: z.string().optional(),
        serials: z.array(z.string()).optional(),
        rejected_quantity: z.string().optional(),
        rejection_reason: z.string().optional(),
        rejection_note: z.string().optional(),
        pack_barcode_id: z.string().optional(),
        pack_quantity: z.string().optional(),
        pack_unit_cost: z.string().optional(),
        units_per_pack: z.string().optional(),
        pack_name: z.string().nullable().optional(),
      }),
    )
    .min(1, { error: () => translate('inventory.lines.v.atLeastOne') })
    .superRefine((lines, ctx) => {
      lines.forEach((line, i) => {
        const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [i, path], message })
        const quantity = line.quantity.trim()
        const negative = quantity.startsWith('-')

        if (!line.variant) issue('variant', translate('inventory.lines.v.product'))
        if (options.count) {
          if (!QUANTITY.test(quantity)) issue('quantity', translate('inventory.lines.v.counted'))
          else if (line.variant && !line.variant.allow_decimal && quantity.includes('.') && !/\.0+$/.test(quantity)) issue('quantity', wholeOnly(line.variant.unit_code))
          const cost = line.unit_cost.trim()
          if (options.cost && cost !== '' && !COST.test(cost)) issue('unit_cost', translate('inventory.lines.v.cost'))
          if (line.variant?.track_batches && !line.batch_id) issue('batch_id', translate('inventory.lines.v.countedBatch'))
          return
        }
        // SC8: a line in packs checks the packs and the price per pack; quantity and unit cost are derived from them.
        const packed = inPack(line)
        const packQuantity = (line.pack_quantity ?? '').trim()
        if (packed && (!QUANTITY.test(packQuantity) || /^0+(\.0+)?$/.test(packQuantity))) {
          issue('pack_quantity', translate('inventory.lines.v.packs'))
        } else if (!(options.signed ? SIGNED_QUANTITY : QUANTITY).test(quantity)) {
          issue('quantity', options.signed ? translate('inventory.lines.v.signed') : translate('inventory.lines.v.positive'))
        } else if (/^-?0+(\.0+)?$/.test(quantity)) {
          issue('quantity', translate('inventory.lines.v.notZero'))
        } else if (line.variant && !line.variant.allow_decimal && quantity.includes('.') && !/\.0+$/.test(quantity)) {
          issue('quantity', wholeOnly(line.variant.unit_code))
        } else if (line.max_quantity && compareDecimal(quantity, line.max_quantity) > 0) {
          issue('quantity', translate('inventory.lines.v.atMost', { max: line.max_quantity }))
        }

        const packCost = (line.pack_unit_cost ?? '').trim()
        const cost = line.unit_cost.trim()
        if (packed && options.cost && (options.cost === 'required' || packCost !== '') && !COST.test(packCost)) issue('pack_unit_cost', translate('inventory.lines.v.packPrice'))
        else if (options.cost === 'required' && !negative && !COST.test(cost)) issue('unit_cost', translate('inventory.lines.v.cost'))
        else if (options.cost === 'optional' && cost !== '' && !COST.test(cost)) issue('unit_cost', translate('inventory.lines.v.cost'))
        if (options.tax && line.tax_rate.trim() !== '' && !decimalPattern(4).test(line.tax_rate.trim())) issue('tax_rate', translate('inventory.lines.v.percent'))

        if (options.discount) {
          const discount = (line.discount_percent ?? '').trim()
          const bonus = (line.bonus_quantity ?? '').trim()
          if (discount !== '' && !DISCOUNT.test(discount)) issue('discount_percent', translate('inventory.lines.v.discount'))
          if (bonus !== '' && !QUANTITY.test(bonus)) issue('bonus_quantity', translate('inventory.lines.v.bonus'))
          else if (line.variant && !line.variant.allow_decimal && bonus.includes('.') && !/\.0+$/.test(bonus)) issue('bonus_quantity', wholeOnly(line.variant.unit_code))
        }

        const needed = serialsNeeded(options.quality ? withAcceptedQuantity(line) : line, options)
        const count = line.serials?.length ?? 0
        if (needed !== null && count !== needed) issue('serials', translate('inventory.lines.v.serials', { count: needed, entered: count }))

        if (line.variant?.track_batches && options.batch) {
          const mode = options.batch === 'signed' ? (negative ? 'out' : 'in') : options.batch
          if (mode === 'in' && line.batch_number.trim() === '') issue('batch_number', translate('inventory.lines.v.batchNumber'))
          if (mode === 'out' && !line.batch_id) issue('batch_id', translate('inventory.lines.v.batch'))
        }
      })
    })
}

/** API line payload (only the fields the endpoint understands). */
export function toApiLine(line: LineValue, options: Options & { sourceField?: string }) {
  const quantity = line.quantity.trim()
  const negative = quantity.startsWith('-')
  const mode = options.batch === 'signed' ? (negative ? 'out' : 'in') : options.batch
  const tracksBatches = !!line.variant?.track_batches
  const rejected = (line.rejected_quantity ?? '').trim()
  const rejects = !!options.quality && /^\d{1,15}(\.\d{1,3})?$/.test(rejected) && !/^0+(\.0+)?$/.test(rejected)

  return {
    variant_id: line.variant?.id ?? '',
    quantity,
    ...(options.cost && !negative ? { unit_cost: line.unit_cost.trim() || null } : {}),
    ...(options.tax ? { tax_rate: line.tax_rate.trim() || null } : {}),
    ...(options.discount ? { discount_percent: line.discount_percent?.trim() || '0', bonus_quantity: line.bonus_quantity?.trim() || '0' } : {}),
    ...(tracksBatches && mode === 'in' ? { batch_number: line.batch_number.trim(), expires_on: line.expires_on || null } : {}),
    ...(tracksBatches && mode === 'out' ? { batch_id: line.batch_id } : {}),
    ...(options.serials && line.variant?.track_serials ? { serials: line.serials ?? [] } : {}),
    ...(options.sourceField && line.source_line_id ? { [options.sourceField]: line.source_line_id } : {}),
    ...(rejects ? { rejected_quantity: rejected, rejection_reason: line.rejection_reason ?? '', rejection_note: line.rejection_note?.trim() || null } : {}),
  }
}

/**
 * SC8 purchase order / receipt line: a line in packs goes as `pack_barcode_id` + `pack_quantity`
 * (+ `pack_unit_cost`) and the server derives quantity and unit cost; pieces chosen explicitly
 * send `pack_barcode_id: null`, so a receipt does not default to the order's pack.
 */
export function toPurchaseApiLine(line: LineValue, options: Options & { sourceField?: string }) {
  const { quantity, unit_cost, ...rest } = toApiLine(line, options)
  if (!inPack(line)) return { ...rest, quantity, ...(unit_cost !== undefined ? { unit_cost } : {}), ...(line.pack_barcode_id === '' ? { pack_barcode_id: null } : {}) }
  const packCost = (line.pack_unit_cost ?? '').trim()
  return { ...rest, pack_barcode_id: line.pack_barcode_id, pack_quantity: (line.pack_quantity ?? '').trim(), ...(packCost !== '' ? { pack_unit_cost: packCost } : {}) }
}

/** Stock count line (Q1 §1): the counted quantity; the server works out the change (counted − in stock) under a row lock. */
export function toCountApiLine(line: LineValue, options: Pick<Options, 'cost'>) {
  return {
    variant_id: line.variant?.id ?? '',
    counted_quantity: line.quantity.trim(),
    ...(options.cost ? { unit_cost: line.unit_cost.trim() || null } : {}),
    ...(line.variant?.track_batches ? { batch_id: line.batch_id } : {}),
  }
}

/**
 * ST2d: how many serial numbers a line of a serial-tracked product needs — one per unit moved
 * (received lines count the free units too); null when the line needs none or its quantity is
 * not a whole number yet.
 */
export function serialsNeeded(line: Pick<LineValue, 'quantity' | 'bonus_quantity'> & { variant: { track_serials?: boolean } | null }, options: Pick<Options, 'serials' | 'discount'>): number | null {
  if (!options.serials || !line.variant?.track_serials) return null
  const quantity = line.quantity.trim().replace(/^-/, '')
  const bonus = options.discount ? (line.bonus_quantity ?? '').trim() || '0' : '0'
  if (!/^\d+(\.0+)?$/.test(quantity) || !/^\d+(\.0+)?$/.test(bonus)) return null
  return Math.trunc(Number(quantity)) + Math.trunc(Number(bonus))
}

/** 'in' or 'out' for a line under a serials option ('signed' decides by the quantity's sign). */
export function serialsMode(options: Pick<Options, 'serials'>, quantity: string): 'in' | 'out' | null {
  if (!options.serials) return null
  return options.serials === 'signed' ? (quantity.trim().startsWith('-') ? 'out' : 'in') : options.serials
}

const SERIAL_ERRORS = { SERIAL_NOT_IN_STOCK: 'inventory.lines.serialNotInStock', SERIAL_IN_STOCK: 'inventory.lines.serialInStock' } as const

/**
 * ST2d: a SERIAL_NOT_IN_STOCK / SERIAL_IN_STOCK refusal (`details.serials`) as errors on the
 * lines holding those serials (matched case-insensitively), e.g. `lines.0.serials`.
 */
export function serialErrors(error: unknown, lines: { serials?: string[] }[]): { path: `lines.${number}.serials`; message: string }[] {
  if (!(error instanceof ApiError) || !(error.code in SERIAL_ERRORS)) return []
  const refused = Array.isArray(error.details.serials) ? (error.details.serials as unknown[]).map(String) : []
  const lower = new Set(refused.map((s) => s.toLowerCase()))
  return lines.flatMap((line, i) => {
    const hit = (line.serials ?? []).filter((s) => lower.has(s.toLowerCase()))
    return hit.length > 0 ? [{ path: `lines.${i}.serials` as const, message: `${translate(SERIAL_ERRORS[error.code as keyof typeof SERIAL_ERRORS])}: ${hit.join(', ')}` }] : []
  })
}

/** handleFormError for document forms with lines, placing serial refusals at the lines' serials. */
export function handleLinesError<T extends FieldValues>(error: unknown, setError: UseFormSetError<T>, fields: readonly Path<T>[], lines: { serials?: string[] }[]): void {
  const found = serialErrors(error, lines)
  if (found.length === 0) {
    handleFormError(error, setError, fields, { nested: true })
    return
  }
  for (const f of found) setError(f.path as Path<T>, { type: 'server', message: f.message })
  toast.error(errorMessage(error))
}

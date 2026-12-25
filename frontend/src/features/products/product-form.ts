import { z } from 'zod'
import { compareDecimal, decimalPattern, isZeroDecimal, MONEY_PATTERN, trimDecimal } from '@/lib/money'
import type { Product, ProductInput } from '@/features/products/api'
import { MAX_SPECIFICATIONS } from '@/features/online-catalog/listing-form'
import { MAX_OPTION_VALUES, MAX_OPTIONS, MAX_VARIANTS, skuFor, splitValues, weightGrams } from '@/features/products/variant-grid'
import { translate } from '@/i18n/use-i18n'
import { say } from '@/i18n/zod-messages'

const money = z.string().trim().regex(MONEY_PATTERN, say('products.validation.amount'))
const optionalMoney = z.union([money, z.literal('')])

const variantSchema = z.object({
  id: z.string().optional(),
  sku: z.string().trim().max(64).regex(/^[A-Za-z0-9\-_./]*$/, say('products.validation.sku')),
  name: z.string().trim().max(255),
  option_values: z.record(z.string(), z.string()),
  purchase_price: money,
  selling_price: money,
  wholesale_price: optionalMoney,
  /** RP1: the online store's regular price (compare-at), above the selling price ("" = none). */
  compare_at_price: optionalMoney,
  reorder_level: z.union([z.string().trim().regex(decimalPattern(3), say('products.validation.decimals3')), z.literal('')]),
  /** Barcodes separated by commas, spaces or new lines. */
  barcodes: z.string(),
  /** BD2a: whole grams ("" = not set). */
  weight_grams: weightGrams,
  is_active: z.boolean(),
})

export const productFormSchema = z
  .object({
    name: z.string().trim().min(1, say('products.validation.required')).max(255),
    description: z.string().max(5000),
    type: z.enum(['standard', 'service']),
    category_id: z.string().nullable(),
    /** MC1: categories besides the main one. */
    extra_category_ids: z.array(z.string()),
    brand_id: z.string().nullable(),
    unit_id: z.string(say('products.validation.unit')).min(1, say('products.validation.unit')),
    tax_rate_id: z.string().nullable(),
    track_stock: z.boolean(),
    track_batches: z.boolean(),
    track_serials: z.boolean(),
    max_discount_percent: z.union([z.string().trim().regex(decimalPattern(2), say('products.validation.percent')).refine((v) => Number(v) <= 100, say('products.validation.max100')), z.literal('')]),
    is_active: z.boolean(),
    /** POS1a: the price is typed at the till for every sale. */
    open_price: z.boolean(),
    /**
     * New products: the single price row. Existing products edit their variants in the
     * variant grid (P1a), so this is empty and the saved variants are sent unchanged.
     */
    variants: z.array(variantSchema).max(1),
    /**
     * PO1, new products only: options such as Size and Color. Every combination of their values
     * becomes a variant with the price row's prices; empty rows are left out.
     */
    options: z.array(z.object({ name: z.string(), values: z.string() })).max(MAX_OPTIONS),
    /** UX3, new products only: put in stock at this store once the product exists ("" = none). */
    opening_stock: z.string().trim(),
    stock_store_id: z.string(),
    /** UX3, new products only: an in-store barcode when none was typed. */
    generate_barcode: z.boolean(),
    /**
     * SP1, new products only: "Material: Cotton" rows of the online listing, saved as a new
     * unpublished listing once the product exists. Empty rows are left out.
     */
    specifications: z.array(z.object({ label: z.string(), value: z.string() })).max(MAX_SPECIFICATIONS, say('onlineCatalog.maxRows', { max: MAX_SPECIFICATIONS })),
  })
  .superRefine((form, ctx) => {
    if ((form.track_batches || form.track_serials) && !form.track_stock && form.type === 'standard') {
      ctx.addIssue({ code: 'custom', path: ['track_stock'], message: translate('products.validation.trackStock') })
    }
    const names = new Set<string>()
    form.options.forEach((o, i) => {
      const name = o.name.trim()
      const values = splitValues(o.values)
      if (!name && values.length === 0) return
      if (!name) ctx.addIssue({ code: 'custom', path: ['options', i, 'name'], message: translate('products.validation.optionName') })
      else if (name.length > 50) ctx.addIssue({ code: 'custom', path: ['options', i, 'name'], message: translate('products.validation.maxChars', { max: 50 }) })
      else if (names.has(name.toLowerCase())) ctx.addIssue({ code: 'custom', path: ['options', i, 'name'], message: translate('products.validation.optionUnique') })
      names.add(name.toLowerCase())
      if (values.length === 0) ctx.addIssue({ code: 'custom', path: ['options', i, 'values'], message: translate('products.validation.optionValues') })
      else if (values.length > MAX_OPTION_VALUES) ctx.addIssue({ code: 'custom', path: ['options', i, 'values'], message: translate('products.validation.maxValues', { max: MAX_OPTION_VALUES }) })
    })
    form.variants.forEach((v, i) => {
      const regular = v.compare_at_price.trim()
      if (regular && MONEY_PATTERN.test(regular) && MONEY_PATTERN.test(v.selling_price.trim()) && compareDecimal(regular, v.selling_price.trim()) <= 0) {
        ctx.addIssue({ code: 'custom', path: ['variants', i, 'compare_at_price'], message: translate('products.validation.compareAt') })
      }
    })
    const count = variantCount(form.options)
    if (count > MAX_VARIANTS) ctx.addIssue({ code: 'custom', path: ['options'], message: translate('products.validation.tooManyVariants', { count: String(count), max: MAX_VARIANTS }) })
    // One barcode belongs to one variant: with options they are added per variant afterwards.
    if (filledOptions(form.options).length > 0 && (form.variants[0]?.barcodes ?? '').trim()) {
      ctx.addIssue({ code: 'custom', path: ['variants', 0, 'barcodes'], message: translate('products.validation.barcodeWithOptions') })
    }
    const labels = new Set<string>()
    form.specifications.forEach((s, i) => {
      const label = s.label.trim()
      const value = s.value.trim()
      if (!label && !value) return
      if (!label) ctx.addIssue({ code: 'custom', path: ['specifications', i, 'label'], message: translate('onlineCatalog.specLabelRequired') })
      else if (label.length > 60) ctx.addIssue({ code: 'custom', path: ['specifications', i, 'label'], message: translate('products.validation.maxChars', { max: 60 }) })
      else if (labels.has(label.toLowerCase())) ctx.addIssue({ code: 'custom', path: ['specifications', i, 'label'], message: translate('products.validation.specificationUnique') })
      labels.add(label.toLowerCase())
      if (!value) ctx.addIssue({ code: 'custom', path: ['specifications', i, 'value'], message: translate('onlineCatalog.specValueRequired') })
      else if (value.length > 200) ctx.addIssue({ code: 'custom', path: ['specifications', i, 'value'], message: translate('products.validation.maxChars', { max: 200 }) })
    })
    if (form.opening_stock && takesOpeningStock(form)) {
      if (!decimalPattern(3).test(form.opening_stock)) {
        ctx.addIssue({ code: 'custom', path: ['opening_stock'], message: translate('products.validation.decimals3') })
      } else if (!isZeroDecimal(form.opening_stock) && !form.stock_store_id) {
        ctx.addIssue({ code: 'custom', path: ['stock_store_id'], message: translate('products.adjust.chooseStore') })
      }
    }
  })

export type ProductFormValues = z.infer<typeof productFormSchema>

/** PO1: the options typed on a new product that have a name and values, values split and de-duplicated. */
export function filledOptions(options: ProductFormValues['options']): { name: string; values: string[] }[] {
  return options.map((o) => ({ name: o.name.trim(), values: splitValues(o.values) })).filter((o) => o.name && o.values.length)
}

/** SP1: the specification rows typed on a new product, trimmed, empty rows left out. */
export function filledSpecifications(rows: ProductFormValues['specifications']): { label: string; value: string }[] {
  return rows.map((r) => ({ label: r.label.trim(), value: r.value.trim() })).filter((r) => r.label || r.value)
}

/** How many variants the options make (1 without options). */
export function variantCount(options: ProductFormValues['options']): number {
  return filledOptions(options).reduce((n, o) => n * o.values.length, 1)
}

function combinations(options: { name: string; values: string[] }[]): Record<string, string>[] {
  let combos: Record<string, string>[] = [{}]
  for (const option of options) combos = combos.flatMap((combo) => option.values.map((value) => ({ ...combo, [option.name]: value })))
  return combos
}
export type VariantFormValues = ProductFormValues['variants'][number]

/** Batches and serial numbers need more than a quantity: those products are stocked on their own page. */
export function takesOpeningStock(form: Pick<ProductFormValues, 'type' | 'track_stock' | 'track_batches' | 'track_serials'>): boolean {
  return form.type === 'standard' && form.track_stock && !form.track_batches && !form.track_serials
}

export function splitList(value: string, separators = /[,\n]+/): string[] {
  return [...new Set(value.split(separators).map((v) => v.trim()).filter(Boolean))]
}

export function emptyVariant(optionValues: Record<string, string> = {}): VariantFormValues {
  return { sku: '', name: '', option_values: optionValues, purchase_price: '', selling_price: '', wholesale_price: '', compare_at_price: '', reorder_level: '', barcodes: '', weight_grams: '', is_active: true }
}

const NEW_ONLY = { options: [] as ProductFormValues['options'], opening_stock: '', stock_store_id: '', generate_barcode: false, specifications: [] as ProductFormValues['specifications'] }

/**
 * A new product that starts as a copy: everything but SKU, barcodes, pictures and stock. With
 * options, `toProductInput` copies the variants and the form has no price row.
 */
export function copyFormValues(source: Product): ProductFormValues {
  const [variant] = source.variants
  return {
    ...toFormValues(source),
    variants: source.options?.length || !variant ? [] : [{
      ...emptyVariant(),
      purchase_price: variant.purchase_price ?? '',
      selling_price: variant.selling_price,
      wholesale_price: variant.wholesale_price ?? '',
      compare_at_price: variant.compare_at_price ?? '',
      reorder_level: isZeroDecimal(variant.reorder_level) ? '' : trimDecimal(variant.reorder_level),
      weight_grams: variant.weight_grams ? String(variant.weight_grams) : '',
    }],
  }
}

/** The next product of the same kind ("Create & add another"): the last one's details without its name, prices and codes. */
export function nextFormValues(last: ProductFormValues, copyOf?: Product): ProductFormValues {
  return { ...last, name: '', description: '', opening_stock: '', variants: copyOf ? copyFormValues(copyOf).variants : [emptyVariant()] }
}

export function toFormValues(product?: Product): ProductFormValues {
  if (!product) {
    return {
      name: '', description: '', type: 'standard', category_id: null, extra_category_ids: [], brand_id: null, unit_id: '', tax_rate_id: null,
      track_stock: true, track_batches: false, track_serials: false, max_discount_percent: '', is_active: true, open_price: false, variants: [emptyVariant()], ...NEW_ONLY,
    }
  }

  return {
    name: product.name,
    description: product.description ?? '',
    type: product.type,
    category_id: product.category?.id ?? null,
    extra_category_ids: (product.extra_categories ?? []).map((c) => c.id),
    brand_id: product.brand?.id ?? null,
    unit_id: product.unit?.id ?? '',
    tax_rate_id: product.tax_rate?.id ?? null,
    track_stock: product.track_stock,
    track_batches: product.track_batches,
    track_serials: product.track_serials,
    max_discount_percent: product.max_discount_percent ?? '',
    is_active: product.is_active,
    open_price: product.open_price ?? false,
    variants: [],
    ...NEW_ONLY,
  }
}

/**
 * The POST/PUT /products body. `current` (editing): details only — options and variants are left
 * out, so the server keeps them as stored (audit PC-01: a page loaded before a price change made
 * elsewhere must not send the old prices back); the variant grid saves those (PUT /products/{id}/variants).
 * `copyOf` (new): a product with options whose variants are created too, with new SKUs and no barcodes.
 */
export function toProductInput(form: ProductFormValues, current?: Product, copyOf?: Product): ProductInput {
  const details = {
    name: form.name.trim(),
    description: form.description.trim() || null,
    type: form.type,
    category_id: form.category_id,
    extra_category_ids: form.extra_category_ids,
    brand_id: form.brand_id,
    unit_id: form.unit_id,
    tax_rate_id: form.tax_rate_id,
    track_stock: form.type === 'standard' && form.track_stock,
    track_batches: form.type === 'standard' && form.track_batches,
    track_serials: form.type === 'standard' && form.track_serials,
    max_discount_percent: form.max_discount_percent || null,
    is_active: form.is_active,
    open_price: form.open_price,
  }

  if (current) return details

  if (copyOf?.options?.length) {
    return {
      ...details,
      options: copyOf.options,
      variants: copyOf.variants.map((v) => ({
        sku: null,
        name: v.name,
        option_values: v.option_values,
        purchase_price: v.purchase_price ?? '0',
        selling_price: v.selling_price,
        wholesale_price: v.wholesale_price,
        compare_at_price: v.compare_at_price ?? null,
        reorder_level: v.reorder_level,
        barcodes: [],
        weight_grams: v.weight_grams ?? null,
        is_active: v.is_active,
      })),
    }
  }

  const options = filledOptions(form.options)
  const [row] = form.variants
  if (options.length && row) {
    // PO1: one variant per combination, each with the price row's prices; a typed SKU starts every SKU.
    return {
      ...details,
      options,
      variants: combinations(options).map((combo) => ({
        sku: row.sku.trim() ? skuFor(row.sku.trim(), combo, options) : null,
        name: null,
        option_values: combo,
        purchase_price: row.purchase_price,
        selling_price: row.selling_price,
        wholesale_price: row.wholesale_price || null,
        compare_at_price: row.compare_at_price.trim() || null,
        reorder_level: row.reorder_level || '0',
        barcodes: [],
        weight_grams: row.weight_grams.trim() ? Number(row.weight_grams.trim()) : null,
        is_active: row.is_active,
      })),
    }
  }

  return {
    ...details,
    options: null,
    variants: form.variants.slice(0, 1).map((v) => ({
      sku: v.sku.trim() || null,
      name: v.name.trim() || null,
      option_values: {},
      purchase_price: v.purchase_price,
      selling_price: v.selling_price,
      wholesale_price: v.wholesale_price || null,
      compare_at_price: v.compare_at_price.trim() || null,
      reorder_level: v.reorder_level || '0',
      barcodes: splitList(v.barcodes, /[\s,]+/),
      weight_grams: v.weight_grams.trim() ? Number(v.weight_grams.trim()) : null,
      is_active: v.is_active,
    })),
  }
}

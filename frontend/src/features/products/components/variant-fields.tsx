import { useState, type KeyboardEvent } from 'react'
import { useWatch, type Control, type FieldErrors, type UseFormRegister, type UseFormSetValue } from 'react-hook-form'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem } from '@/components/common/page-part'
import { Input } from '@/components/ui/input'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { ExistingProductHint } from '@/features/products/components/existing-product-hint'
import { hasBarcode, hasSku, useExistingMatches } from '@/features/products/existing-products'
import { splitList, type ProductFormValues } from '@/features/products/product-form'
import { useI18n } from '@/i18n/use-i18n'
import { addPercent, compareDecimal, MONEY_PATTERN, percentAbove, subtractDecimal, trimDecimal } from '@/lib/money'

type Props = {
  index: number
  register: UseFormRegister<ProductFormValues>
  control: Control<ProductFormValues>
  setValue: UseFormSetValue<ProductFormValues>
  errors: FieldErrors<ProductFormValues>
}

function err(errors: FieldErrors<ProductFormValues>, index: number, field: string): string | undefined {
  const row = errors.variants?.[index] as Record<string, { message?: string } | Record<string, { message?: string }>> | undefined
  const value = row?.[field]
  if (!value) return undefined
  if ('message' in value && typeof value.message === 'string') return value.message
  // Nested barcode errors ("barcodes.0") from the server.
  return Object.values(value).find((v): v is { message?: string } => typeof v === 'object' && v !== null && 'message' in v)?.message
}

/** What one unit earns at the typed prices; says so when it would sell below cost (`loss`). `className`: how much of the row it takes. */
function ProfitHint({ cost, selling, loss, className }: { cost: string; selling: string; loss: boolean; className: string }) {
  const { t, money } = useI18n()
  const currency = useAuth().organization?.base_currency
  return loss ? (
    <p role="status" className={`text-sm ${className} text-warning-soft-foreground`}>{t('products.price.belowCost', { amount: money(subtractDecimal(cost, selling, 2), currency) })}</p>
  ) : (
    <p role="status" className={`text-sm ${className} text-muted-foreground`}>{t('products.price.profit', { amount: money(subtractDecimal(selling, cost, 2), currency) })}</p>
  )
}

/**
 * UX3: profit in % of the cost. Typing one sets the selling price; otherwise it follows the two
 * prices. Nothing is stored: the selling price is.
 */
function ProfitPercentInput({ index, control, setValue, ...field }: Pick<Props, 'index' | 'control' | 'setValue'> & { id?: string; 'aria-describedby'?: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const [cost = '', selling = ''] = useWatch({ control, name: [`variants.${index}.purchase_price`, `variants.${index}.selling_price`] }).map((v) => v?.trim())
  const hasCost = MONEY_PATTERN.test(cost) && compareDecimal(cost, '0') > 0
  const current = hasCost && MONEY_PATTERN.test(selling) ? trimDecimal(percentAbove(cost, selling)) : ''

  return (
    <Input
      {...field}
      inputMode="decimal"
      placeholder="0"
      disabled={!hasCost}
      value={draft ?? current}
      onChange={(e) => {
        setDraft(e.target.value)
        const percent = e.target.value.trim()
        if (MONEY_PATTERN.test(percent)) setValue(`variants.${index}.selling_price`, addPercent(cost, percent), { shouldDirty: true, shouldValidate: true })
      }}
      onBlur={() => setDraft(null)}
    />
  )
}

/** Prices, SKU, barcodes, reorder level and weight of a new product's single variant. */
export function VariantFields({ index, register, control, setValue, errors }: Props) {
  const p = `variants.${index}` as const
  const { t } = useI18n()
  const can = useCan()
  const [sku = '', barcodes = ''] = useWatch({ control, name: [`${p}.sku`, `${p}.barcodes`] })
  const takenSku = useExistingMatches(splitList(sku), hasSku)
  const takenBarcodes = useExistingMatches(splitList(barcodes, /[\s,]+/), hasBarcode)
  const [cost = '', selling = ''] = useWatch({ control, name: [`${p}.purchase_price`, `${p}.selling_price`] }).map((v) => v?.trim())
  const priced = MONEY_PATTERN.test(cost) && MONEY_PATTERN.test(selling) && compareDecimal(selling, '0') !== 0
  const loss = priced && compareDecimal(selling, cost) < 0

  /** A scanner ends every code with Enter: that starts the next code instead of creating the product. */
  const nextBarcode = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    e.preventDefault()
    const codes = splitList(e.currentTarget.value, /[\s,]+/)
    setValue(`${p}.barcodes`, codes.length ? `${codes.join(', ')}, ` : '', { shouldDirty: true })
  }

  return (
    <PageFields className="grid grid-cols-2 items-start gap-4 sm:grid-cols-4">
      <FormField name="purchase_price" required label={t('products.grid.col.purchase_price')} error={err(errors, index, 'purchase_price')}>
        <Input inputMode="decimal" placeholder="0.00" {...register(`${p}.purchase_price`)} />
      </FormField>
      <FormField name="profit_percent" label={t('products.price.percent')}>
        <ProfitPercentInput index={index} control={control} setValue={setValue} />
      </FormField>
      <FormField name="selling_price" required label={t('products.grid.col.selling_price')} error={err(errors, index, 'selling_price')}>
        <Input inputMode="decimal" placeholder="0.00" {...register(`${p}.selling_price`)} />
      </FormField>
      {/* RP1: the online store's regular price, shown crossed out next to the selling price. */}
      {can('online_catalog.manage') && (
        <FormField name="compare_at_price" label={t('products.grid.col.compare_at_price')} hint={t('products.price.regularHint')} error={err(errors, index, 'compare_at_price')}>
          <Input inputMode="decimal" placeholder={t('products.variant.optional')} {...register(`${p}.compare_at_price`)} />
        </FormField>
      )}
      <FormField name="wholesale_price" label={t('products.grid.col.wholesale_price')} error={err(errors, index, 'wholesale_price')}>
        <Input inputMode="decimal" placeholder={t('products.variant.optional')} {...register(`${p}.wholesale_price`)} />
      </FormField>
      <PageItem id="profit" stays={loss}>{priced && <ProfitHint cost={cost} selling={selling} loss={loss} className="col-span-full" />}</PageItem>
      <FormField name="sku" label={t('products.grid.col.sku')} error={err(errors, index, 'sku')} hint={takenSku.length ? <ExistingProductHint matches={takenSku} text="products.form.codeExists" /> : undefined} className="col-span-2">
        <Input placeholder={t('products.grid.auto')} className="font-mono" {...register(`${p}.sku`)} />
      </FormField>
      <FormField name="barcodes" label={t('products.grid.col.barcodes')} error={err(errors, index, 'barcodes')} hint={<ExistingProductHint matches={takenBarcodes} text="products.form.codeExists">{t('products.price.barcodesHint')}</ExistingProductHint>} className="col-span-2">
        <Input placeholder={t('products.variant.barcodesPlaceholder')} className="font-mono" {...register(`${p}.barcodes`)} onKeyDown={nextBarcode} />
      </FormField>
      <FormField name="reorder_level" label={t('products.grid.col.reorder_level')} hint={t('products.price.reorderHint')} error={err(errors, index, 'reorder_level')} className="sm:col-span-2">
        <Input inputMode="decimal" placeholder="0" {...register(`${p}.reorder_level`)} />
      </FormField>
      <FormField name="weight_grams" label={t('products.grid.col.weight_grams')} hint={t('products.price.weightHint')} error={err(errors, index, 'weight_grams')} className="sm:col-span-2">
        <Input inputMode="numeric" placeholder={t('products.variant.optional')} {...register(`${p}.weight_grams`)} />
      </FormField>
    </PageFields>
  )
}

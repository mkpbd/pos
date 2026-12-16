import { useWatch, type Control, type FieldErrors, type UseFormRegister } from 'react-hook-form'
import { FormField } from '@/components/common/form-field'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/features/auth/use-auth'
import type { ProductFormValues } from '@/features/products/product-form'
import { useI18n } from '@/i18n/use-i18n'
import { compareDecimal, MONEY_PATTERN, subtractDecimal } from '@/lib/money'

type Props = {
  index: number
  register: UseFormRegister<ProductFormValues>
  control: Control<ProductFormValues>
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

/** What one unit earns at the typed prices; says so when it would sell below cost. */
function ProfitHint({ index, control }: Pick<Props, 'index' | 'control'>) {
  const { t, money } = useI18n()
  const currency = useAuth().organization?.base_currency
  const [cost = '', selling = ''] = useWatch({ control, name: [`variants.${index}.purchase_price`, `variants.${index}.selling_price`] }).map((v) => v?.trim())
  if (!MONEY_PATTERN.test(cost) || !MONEY_PATTERN.test(selling) || compareDecimal(selling, '0') === 0) return null
  return compareDecimal(selling, cost) < 0 ? (
    <p role="status" className="text-sm col-span-full text-warning-soft-foreground sm:order-1">{t('products.price.belowCost', { amount: money(subtractDecimal(cost, selling, 2), currency) })}</p>
  ) : (
    <p role="status" className="text-sm col-span-full text-muted-foreground sm:order-1">{t('products.price.profit', { amount: money(subtractDecimal(selling, cost, 2), currency) })}</p>
  )
}

/** Prices, SKU, barcodes, reorder level and weight of a new product's single variant. */
export function VariantFields({ index, register, control, errors }: Props) {
  const p = `variants.${index}` as const
  const { t } = useI18n()

  return (
    <div className="grid grid-cols-2 items-start gap-4 sm:grid-cols-3">
      <FormField label={t('products.grid.col.purchase_price')} error={err(errors, index, 'purchase_price')}>
        <Input inputMode="decimal" placeholder="0.00" {...register(`${p}.purchase_price`)} />
      </FormField>
      <FormField label={t('products.grid.col.selling_price')} error={err(errors, index, 'selling_price')}>
        <Input inputMode="decimal" placeholder="0.00" {...register(`${p}.selling_price`)} />
      </FormField>
      {/* Phones: right under the two prices; wider: below the row of prices. */}
      <ProfitHint index={index} control={control} />
      <FormField label={t('products.grid.col.wholesale_price')} error={err(errors, index, 'wholesale_price')}>
        <Input inputMode="decimal" placeholder={t('products.variant.optional')} {...register(`${p}.wholesale_price`)} />
      </FormField>
      <FormField label={t('products.grid.col.sku')} error={err(errors, index, 'sku')} className="sm:order-2">
        <Input placeholder={t('products.grid.auto')} className="font-mono" {...register(`${p}.sku`)} />
      </FormField>
      <FormField label={t('products.grid.col.barcodes')} error={err(errors, index, 'barcodes')} className="col-span-2 sm:order-2">
        <Input placeholder={t('products.variant.barcodesPlaceholder')} className="font-mono" {...register(`${p}.barcodes`)} />
      </FormField>
      <FormField label={t('products.grid.col.reorder_level')} hint={t('products.price.reorderHint')} error={err(errors, index, 'reorder_level')} className="sm:order-2">
        <Input inputMode="decimal" placeholder="0" {...register(`${p}.reorder_level`)} />
      </FormField>
      <FormField label={t('products.grid.col.weight_grams')} hint={t('products.price.weightHint')} error={err(errors, index, 'weight_grams')} className="sm:order-2">
        <Input inputMode="numeric" placeholder={t('products.variant.optional')} {...register(`${p}.weight_grams`)} />
      </FormField>
    </div>
  )
}

import type { ReactNode } from 'react'
import { Controller, type Control, type FieldErrors, type UseFormRegister } from 'react-hook-form'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import type { ProductFormValues } from '@/features/products/product-form'
import { useI18n } from '@/i18n/use-i18n'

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

function Cell({ error, children }: { label: string; error?: string; children: ReactNode }) {
  // Client-side messages are already in the current language; a key would be translated too.
  const { message } = useI18n()
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {children}
      {error && <p className="text-xs text-destructive">{message(error)}</p>}
    </div>
  )
}

/** Inputs of one variant row (used in the single-variant form and the variants table). */
export function VariantFields({ index, register, control, errors }: Props) {
  const p = `variants.${index}` as const
  const { t } = useI18n()

  return (
    <>
      <Cell label={t('products.grid.col.sku')} error={err(errors, index, 'sku')}>
        <Input aria-label={t('products.grid.col.sku')} placeholder={t('products.grid.auto')} className="font-mono" {...register(`${p}.sku`)} />
      </Cell>
      <Cell label={t('products.grid.col.purchase_price')} error={err(errors, index, 'purchase_price')}>
        <Input aria-label={t('products.grid.col.purchase_price')} inputMode="decimal" placeholder="0.00" {...register(`${p}.purchase_price`)} />
      </Cell>
      <Cell label={t('products.grid.col.selling_price')} error={err(errors, index, 'selling_price')}>
        <Input aria-label={t('products.grid.col.selling_price')} inputMode="decimal" placeholder="0.00" {...register(`${p}.selling_price`)} />
      </Cell>
      <Cell label={t('products.grid.col.wholesale_price')} error={err(errors, index, 'wholesale_price')}>
        <Input aria-label={t('products.grid.col.wholesale_price')} inputMode="decimal" placeholder={t('products.variant.optional')} {...register(`${p}.wholesale_price`)} />
      </Cell>
      <Cell label={t('products.grid.col.reorder_level')} error={err(errors, index, 'reorder_level')}>
        <Input aria-label={t('products.grid.col.reorder_level')} inputMode="decimal" placeholder="0" {...register(`${p}.reorder_level`)} />
      </Cell>
      <Cell label={t('products.grid.col.weight_grams')} error={err(errors, index, 'weight_grams')}>
        <Input aria-label={t('products.grid.col.weight_grams')} inputMode="numeric" placeholder={t('products.variant.optional')} {...register(`${p}.weight_grams`)} />
      </Cell>
      <Cell label={t('products.grid.col.barcodes')} error={err(errors, index, 'barcodes')}>
        <Input aria-label={t('products.grid.col.barcodes')} placeholder={t('products.variant.barcodesPlaceholder')} className="font-mono" {...register(`${p}.barcodes`)} />
      </Cell>
      <Controller
        control={control}
        name={`${p}.is_active`}
        render={({ field }) => <Switch aria-label={t('products.variant.active')} checked={field.value} onCheckedChange={field.onChange} className="self-center" />}
      />
    </>
  )
}

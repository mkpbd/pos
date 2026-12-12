import { Controller, useFieldArray, type Control, type FieldErrors, type UseFormRegister } from 'react-hook-form'
import { PlusIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { VariantGridValues } from '@/features/products/variant-grid'
import { useT } from '@/i18n/use-i18n'

type Props = {
  index: number
  /** The variant's label, e.g. "Red / M". */
  label: string
  control: Control<VariantGridValues>
  register: UseFormRegister<VariantGridValues>
  errors: FieldErrors<VariantGridValues>
  branches: { id: string; name: string }[]
}

type RowErrors = Record<string, Record<string, { message?: string } | undefined>[] | undefined>

function FieldError({ message }: { message: string | undefined }) {
  return message ? <p className="text-xs text-destructive">{message}</p> : null
}

/**
 * ST2c: one variant's pack barcodes (a carton scans as its units), quantity breaks (a lower unit
 * price from a quantity on) and branch prices, part of the variant grid's form.
 */
export function VariantExtras({ index, label, control, register, errors, branches }: Props) {
  const t = useT()
  const packs = useFieldArray({ control, name: `variants.${index}.packs` })
  const tiers = useFieldArray({ control, name: `variants.${index}.price_tiers` })
  const prices = useFieldArray({ control, name: `variants.${index}.branch_prices` })
  const row = (errors.variants?.[index] ?? {}) as unknown as RowErrors
  const err = (list: string, j: number, field: string) => row[list]?.[j]?.[field]?.message

  return (
    <div className="grid gap-4 p-2 md:grid-cols-3" role="group" aria-label={t('products.grid.packsPricesOf', { label })}>
      <section className="flex flex-col gap-2">
        <h4 className="text-xs font-semibold">{t('products.extras.packs')}</h4>
        <p className="text-xs text-muted-foreground">{t('products.extras.packsHint')}</p>
        {packs.fields.map((f, j) => (
          <div key={f.id} className="grid grid-cols-[minmax(0,1.4fr)_4rem_minmax(0,1fr)_5rem_auto] items-start gap-1">
            <div>
              <Input aria-label={t('products.extras.packBarcode', { n: j + 1 })} placeholder={t('products.extras.barcode')} className="h-8 font-mono text-xs" aria-invalid={err('packs', j, 'barcode') ? true : undefined} {...register(`variants.${index}.packs.${j}.barcode`)} />
              <FieldError message={err('packs', j, 'barcode')} />
            </div>
            <div>
              <Input aria-label={t('products.extras.packUnits', { n: j + 1 })} placeholder={t('products.extras.units')} inputMode="decimal" className="h-8 text-right" aria-invalid={err('packs', j, 'units') ? true : undefined} {...register(`variants.${index}.packs.${j}.units`)} />
              <FieldError message={err('packs', j, 'units')} />
            </div>
            <div>
              <Input aria-label={t('products.extras.packName', { n: j + 1 })} placeholder={t('products.extras.packNamePlaceholder')} className="h-8" aria-invalid={err('packs', j, 'pack_name') ? true : undefined} {...register(`variants.${index}.packs.${j}.pack_name`)} />
              <FieldError message={err('packs', j, 'pack_name')} />
            </div>
            <div>
              {/* SC10: the whole pack's selling price; empty = units at the unit price. */}
              <Input aria-label={t('products.extras.packPrice', { n: j + 1 })} placeholder={t('products.extras.packPricePlaceholder')} inputMode="decimal" className="h-8 text-right" aria-invalid={err('packs', j, 'price') ? true : undefined} {...register(`variants.${index}.packs.${j}.price`)} />
              <FieldError message={err('packs', j, 'price')} />
            </div>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t('products.extras.removePack', { n: j + 1 })} onClick={() => packs.remove(j)}><Trash2Icon /></Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="xs" className="self-start" disabled={packs.fields.length >= 10} onClick={() => packs.append({ barcode: '', units: '', pack_name: '', price: '' })}>
          <PlusIcon data-icon="inline-start" /> {t('products.extras.addPack')}
        </Button>
      </section>

      <section className="flex flex-col gap-2">
        <h4 className="text-xs font-semibold">{t('products.extras.tiers')}</h4>
        <p className="text-xs text-muted-foreground">{t('products.extras.tiersHint')}</p>
        {tiers.fields.map((f, j) => (
          <div key={f.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-1">
            <div>
              <Input aria-label={t('products.extras.tierQuantity', { n: j + 1 })} placeholder={t('products.extras.fromQty')} inputMode="decimal" className="h-8 text-right" aria-invalid={err('price_tiers', j, 'min_quantity') ? true : undefined} {...register(`variants.${index}.price_tiers.${j}.min_quantity`)} />
              <FieldError message={err('price_tiers', j, 'min_quantity')} />
            </div>
            <div>
              <Input aria-label={t('products.extras.tierPrice', { n: j + 1 })} placeholder={t('products.extras.unitPrice')} inputMode="decimal" className="h-8 text-right" aria-invalid={err('price_tiers', j, 'price') ? true : undefined} {...register(`variants.${index}.price_tiers.${j}.price`)} />
              <FieldError message={err('price_tiers', j, 'price')} />
            </div>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t('products.extras.removeTier', { n: j + 1 })} onClick={() => tiers.remove(j)}><Trash2Icon /></Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="xs" className="self-start" disabled={tiers.fields.length >= 20} onClick={() => tiers.append({ min_quantity: '', price: '' })}>
          <PlusIcon data-icon="inline-start" /> {t('products.extras.addTier')}
        </Button>
      </section>

      <section className="flex flex-col gap-2">
        <h4 className="text-xs font-semibold">{t('products.extras.branchPrices')}</h4>
        <p className="text-xs text-muted-foreground">{t('products.extras.branchPricesHint')}</p>
        {prices.fields.map((f, j) => (
          <div key={f.id} className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] items-start gap-1">
            <div>
              <Controller control={control} name={`variants.${index}.branch_prices.${j}.branch_id`} render={({ field }) => (
                <Select value={field.value || undefined} onValueChange={field.onChange}>
                  <SelectTrigger size="sm" className="w-full" aria-label={t('products.extras.branchOf', { n: j + 1 })} aria-invalid={err('branch_prices', j, 'branch_id') ? true : undefined}>
                    <SelectValue placeholder={t('products.extras.branch')} />
                  </SelectTrigger>
                  <SelectContent>
                    {branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                    {field.value && !branches.some((b) => b.id === field.value) && <SelectItem value={field.value}>{t('products.extras.inactiveBranch')}</SelectItem>}
                  </SelectContent>
                </Select>
              )} />
              <FieldError message={err('branch_prices', j, 'branch_id')} />
            </div>
            <div>
              <Input aria-label={t('products.extras.branchPrice', { n: j + 1 })} placeholder={t('products.extras.price')} inputMode="decimal" className="h-8 text-right" aria-invalid={err('branch_prices', j, 'price') ? true : undefined} {...register(`variants.${index}.branch_prices.${j}.price`)} />
              <FieldError message={err('branch_prices', j, 'price')} />
            </div>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t('products.extras.removeBranch', { n: j + 1 })} onClick={() => prices.remove(j)}><Trash2Icon /></Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="xs" className="self-start" disabled={branches.length === 0} onClick={() => prices.append({ branch_id: '', price: '' })}>
          <PlusIcon data-icon="inline-start" /> {t('products.extras.addBranchPrice')}
        </Button>
      </section>
    </div>
  )
}

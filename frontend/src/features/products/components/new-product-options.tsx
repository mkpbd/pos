import { PlusIcon, Trash2Icon } from 'lucide-react'
import { useFieldArray, useWatch, type UseFormReturn } from 'react-hook-form'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { filledOptions, variantCount, type ProductFormValues } from '@/features/products/product-form'
import { MAX_OPTIONS, MAX_VARIANTS } from '@/features/products/variant-grid'
import { useI18n, useT } from '@/i18n/use-i18n'

/**
 * Shortcuts for the options most products are sold in. The saved name stays English in every
 * language: the store's Size and Color filters and the size guide find the option by it.
 */
const COMMON = [
  { key: 'size', name: 'Size' },
  { key: 'color', name: 'Color' },
] as const

/**
 * PO1: sizes, colours… of a new product. Every combination of the values becomes a variant
 * with the price below, created with the product; prices and stock can differ per variant
 * in the variant grid afterwards.
 */
export function NewProductOptions({ form }: { form: UseFormReturn<ProductFormValues> }) {
  const t = useT()
  const { message } = useI18n()
  const rows = useFieldArray({ control: form.control, name: 'options' })
  const options = useWatch({ control: form.control, name: 'options' }) ?? []
  const filled = filledOptions(options)
  const count = variantCount(options)
  const errors = form.formState.errors.options
  const names = new Set(options.map((o) => o.name.trim().toLowerCase()))
  const full = rows.fields.length >= MAX_OPTIONS

  const add = (name = '') => {
    // An empty row is used before a new one is added.
    const empty = options.findIndex((o) => !o.name.trim() && !o.values.trim())
    if (empty >= 0) {
      form.setValue(`options.${empty}.name`, name, { shouldDirty: true })
      form.setFocus(name ? `options.${empty}.values` : `options.${empty}.name`)
      return
    }
    rows.append({ name, values: '' }, { focusName: name ? `options.${rows.fields.length}.values` : `options.${rows.fields.length}.name` })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('products.newOptions.title')}</CardTitle>
        <CardDescription>{t('products.newOptions.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {rows.fields.map((field, i) => (
          <div key={field.id} className="grid items-start gap-2 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]" data-testid="new-option">
            <FormField label={t('products.grid.option', { n: i + 1 })} error={errors?.[i]?.name?.message}>
              <Input placeholder={t('products.grid.optionPlaceholder')} {...form.register(`options.${i}.name`)} />
            </FormField>
            <FormField label={t('products.grid.optionValues', { n: i + 1 })} error={errors?.[i]?.values?.message}>
              <Input placeholder={t('products.grid.optionValuesPlaceholder')} {...form.register(`options.${i}.values`)} />
            </FormField>
            <Button type="button" variant="ghost" size="icon" className="sm:mt-6" aria-label={t('products.grid.removeOption', { n: i + 1 })} onClick={() => rows.remove(i)}>
              <Trash2Icon />
            </Button>
          </div>
        ))}
        {!full && (
          <div className="flex flex-wrap gap-2">
            {COMMON.map(({ key, name }) =>
              names.has(name.toLowerCase()) ? null : (
                <Button key={key} type="button" variant="outline" size="sm" onClick={() => add(name)}>
                  <PlusIcon data-icon="inline-start" /> {t(`products.newOptions.${key}`)}
                </Button>
              ),
            )}
            <Button type="button" variant="outline" size="sm" onClick={() => add()}>
              <PlusIcon data-icon="inline-start" /> {t('products.grid.addOption')}
            </Button>
          </div>
        )}
        {errors?.message && <p className="text-sm text-destructive">{message(errors.message)}</p>}
        {errors?.root?.message && <p className="text-sm text-destructive">{message(errors.root.message)}</p>}
        {filled.length > 0 && count <= MAX_VARIANTS && (
          <p className="text-sm" role="status" data-testid="new-variant-count">
            {t('products.newOptions.count', { count })}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

import { PlusIcon, Trash2Icon } from 'lucide-react'
import { useId } from 'react'
import { useFieldArray, useWatch, type UseFormReturn } from 'react-hook-form'
import { CardHead } from '@/components/common/card-head'
import { FormField } from '@/components/common/form-field'
import { PageItem, PageItems } from '@/components/common/page-part'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useAttributesQuery } from '@/features/catalog/api'
import { AttributeNameList, AttributeValuePicks } from '@/features/products/components/attribute-picks'
import { filledOptions, variantCount, type ProductFormValues } from '@/features/products/product-form'
import { MAX_OPTIONS, MAX_VARIANTS } from '@/features/products/variant-grid'
import { useI18n, useT } from '@/i18n/use-i18n'

/**
 * Shortcuts for the options most products are sold in. The saved name stays English in every
 * language: the store's Size and Color filters and the size guide find the option by it.
 * AT1: hidden when the Attribute Master has the attribute (under any of `same`): its own
 * shortcut is shown instead, so the option links to it.
 */
const COMMON = [
  { key: 'size', name: 'Size', same: ['size'] },
  { key: 'color', name: 'Color', same: ['color', 'colour'] },
] as const

/** AT1: Attribute Master shortcuts shown at most; every attribute is offered while typing a name. */
const MAX_ATTRIBUTE_SHORTCUTS = 8

/**
 * PO1: sizes, colours… of a new product. Every combination of the values becomes a variant
 * with the price below, created with the product; prices and stock can differ per variant
 * in the variant grid afterwards.
 */
export function NewProductOptions({ form }: { form: UseFormReturn<ProductFormValues> }) {
  const t = useT()
  const ids = useId()
  const { message } = useI18n()
  const attributes = useAttributesQuery()
  const rows = useFieldArray({ control: form.control, name: 'options' })
  const options = useWatch({ control: form.control, name: 'options' }) ?? []
  const filled = filledOptions(options)
  const count = variantCount(options)
  const errors = form.formState.errors.options
  const names = new Set(options.map((o) => o.name.trim().toLowerCase()))
  const full = rows.fields.length >= MAX_OPTIONS
  const known = attributes.data ?? []
  const knownNames = new Set(known.map((a) => a.name.toLowerCase()))
  const shortcuts = [
    ...known.filter((a) => !names.has(a.name.toLowerCase())).slice(0, MAX_ATTRIBUTE_SHORTCUTS).map((a) => ({ key: a.id, name: a.name, label: a.name })),
    ...COMMON.filter((c) => !c.same.some((n) => knownNames.has(n) || names.has(n))).map((c) => ({ key: c.key, name: c.name, label: t(`products.newOptions.${c.key}`) })),
  ]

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
      <CardHead title={t('products.newOptions.title')} description={t('products.newOptions.description')} />
      <CardContent className="flex flex-col gap-4">
        {rows.fields.map((field, i) => (
          <div key={field.id} className="grid items-start gap-2 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]" data-testid="new-option">
            <FormField label={t('products.grid.option', { n: i + 1 })} error={errors?.[i]?.name?.message}>
              <Input placeholder={t('products.grid.optionPlaceholder')} list={`${ids}-attributes`} {...form.register(`options.${i}.name`)} />
            </FormField>
            <div className="flex flex-col gap-1">
              <FormField label={t('products.grid.optionValues', { n: i + 1 })} error={errors?.[i]?.values?.message}>
                <Input placeholder={t('products.grid.optionValuesPlaceholder')} {...form.register(`options.${i}.values`)} />
              </FormField>
              <AttributeValuePicks
                attributes={attributes.data}
                name={options[i]?.name}
                values={options[i]?.values}
                onPick={(values) => form.setValue(`options.${i}.values`, values, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })}
              />
            </div>
            <Button type="button" variant="ghost" size="icon" className="sm:mt-6" aria-label={t('products.grid.removeOption', { n: i + 1 })} onClick={() => rows.remove(i)}>
              <Trash2Icon />
            </Button>
          </div>
        ))}
        {!full && (
          <PageItems className="flex flex-wrap gap-2">
            <PageItem id="shortcuts">
              <>
                {shortcuts.map(({ key, name, label }) => (
                  <Button key={key} type="button" variant="outline" size="sm" onClick={() => add(name)}>
                    <PlusIcon data-icon="inline-start" /> {label}
                  </Button>
                ))}
              </>
            </PageItem>
            <PageItem id="add_option">
              {(words) => (
                <Button type="button" variant="outline" size="sm" onClick={() => add()}>
                  <PlusIcon data-icon="inline-start" /> {words(t('products.grid.addOption'))}
                </Button>
              )}
            </PageItem>
          </PageItems>
        )}
        <AttributeNameList id={`${ids}-attributes`} attributes={attributes.data} />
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

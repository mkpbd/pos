import { PlusIcon, Trash2Icon } from 'lucide-react'
import { useFieldArray, type UseFormReturn } from 'react-hook-form'
import { CardHead } from '@/components/common/card-head'
import { PageItem } from '@/components/common/page-part'
import { useItemWords } from '@/components/common/page-part-context'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { MAX_SPECIFICATIONS } from '@/features/online-catalog/listing-form'
import type { ProductFormValues } from '@/features/products/product-form'
import { useI18n, useT } from '@/i18n/use-i18n'

/**
 * SP1: "Material: Cotton" rows of a new product, shown on its online store page. Saved as the
 * product's first (unpublished) listing once the product exists; edited afterwards in the
 * product's Online store section.
 */
export function NewProductSpecifications({ form }: { form: UseFormReturn<ProductFormValues> }) {
  const t = useT()
  const { message } = useI18n()
  const rows = useFieldArray({ control: form.control, name: 'specifications' })
  const errors = form.formState.errors.specifications
  const words = useItemWords()

  return (
    <Card>
      <CardHead title={t('onlineCatalog.listing.specifications')} description={t('products.newSpecs.description')} />
      <CardContent className="flex flex-col gap-3">
        {rows.fields.length > 0 && (
          <ol className="flex flex-col gap-2" aria-label={words('heading', t('onlineCatalog.listing.specifications'))}>
            {rows.fields.map((row, i) => (
              <li key={row.id} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-start" data-testid="new-specification">
                <div className="flex flex-col gap-1">
                  <Input aria-label={t('onlineCatalog.listing.specLabel', { n: i + 1 })} placeholder={t('onlineCatalog.listing.labelPlaceholder')} maxLength={60} aria-invalid={errors?.[i]?.label ? true : undefined} {...form.register(`specifications.${i}.label`)} />
                  {errors?.[i]?.label?.message && <p className="text-sm text-destructive">{errors[i]?.label?.message}</p>}
                </div>
                <div className="flex flex-col gap-1">
                  <Input aria-label={t('onlineCatalog.listing.specValue', { n: i + 1 })} placeholder={t('onlineCatalog.listing.valuePlaceholder')} maxLength={200} aria-invalid={errors?.[i]?.value ? true : undefined} {...form.register(`specifications.${i}.value`)} />
                  {errors?.[i]?.value?.message && <p className="text-sm text-destructive">{errors[i]?.value?.message}</p>}
                </div>
                <Button type="button" variant="ghost" size="icon" aria-label={t('onlineCatalog.listing.specRemove', { n: i + 1 })} onClick={() => rows.remove(i)}>
                  <Trash2Icon />
                </Button>
              </li>
            ))}
          </ol>
        )}
        {errors?.message && <p className="text-sm text-destructive">{message(errors.message)}</p>}
        {rows.fields.length < MAX_SPECIFICATIONS && (
          <PageItem id="add">
            {(words) => (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="self-start"
                onClick={() => rows.append({ label: '', value: '' }, { focusName: `specifications.${rows.fields.length}.label` })}
              >
                <PlusIcon data-icon="inline-start" /> {words(t('onlineCatalog.listing.addSpecification'))}
              </Button>
            )}
          </PageItem>
        )}
      </CardContent>
    </Card>
  )
}

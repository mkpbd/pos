import { useMemo } from 'react'
import { toast } from 'sonner'
import { flattenCategoryTree, parentChoices, useCatalogList, useSaveCatalogRecord } from '@/features/catalog/api'
import { CatalogRecordDialog, type FieldConfig } from '@/features/catalog/components/catalog-record-dialog'
import { useT } from '@/i18n/use-i18n'

export type QuickAdd = { kind: 'categories' | 'brands' | 'units'; name: string }

/** U5b: the window is the Catalog page's for that record, so a design of it shows here too. */
const WINDOWS = { categories: 'window.catalog.category', brands: 'window.catalog.brand', units: 'window.catalog.unit' } as const

type Values = { name: string; parent_id?: string | null; code?: string; allow_decimal?: boolean }

/**
 * Creates a category, brand or unit without leaving the product form. Render it outside the
 * product's <form>: its own submit would bubble into that one.
 */
export function QuickAddDialog({ kind, name, onClose, onCreated }: QuickAdd & { onClose: () => void; onCreated: (id: string) => void }) {
  const t = useT()
  const save = useSaveCatalogRecord(kind)
  const categories = useCatalogList('categories', kind === 'categories')
  const defaults = useMemo<Values>(() => ({
    name,
    ...(kind === 'categories' ? { parent_id: null } : {}),
    ...(kind === 'units' ? { code: '', allow_decimal: false } : {}),
  }), [kind, name])
  const fields: FieldConfig<Values>[] = [{ name: 'name', label: t('catalog.field.name'), type: 'text', rules: { required: t('catalog.required') } }]
  if (kind === 'categories') {
    fields.push({
      name: 'parent_id', label: t('catalog.field.parent'), type: 'select', noneLabel: t('catalog.field.topLevel'),
      // PC-03: not where the tree would pass its 4 levels.
      options: parentChoices(flattenCategoryTree(categories.data ?? []), null).filter((c) => c.is_active).map((c) => ({ value: c.id, label: c.path })),
    })
  }
  if (kind === 'units') {
    fields.push(
      { name: 'code', label: t('catalog.field.code'), type: 'text', rules: { required: t('catalog.required') }, hint: t('catalog.field.codeHint') },
      { name: 'allow_decimal', label: t('catalog.field.allowDecimal'), type: 'switch', hint: t('catalog.field.allowDecimalHint') },
    )
  }

  return (
    <CatalogRecordDialog<Values>
      window={WINDOWS[kind]}
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(`catalog.${kind}.new`)}
      fields={fields}
      defaultValues={defaults}
      submitLabel={t(`catalog.${kind}.create`)}
      isPending={save.isPending}
      onSubmit={(values) =>
        save.mutateAsync({ input: { ...values, is_active: true } as never }).then((created) => {
          toast.success(t('catalog.saved', { name: created.name }))
          onCreated(created.id)
        })
      }
    />
  )
}

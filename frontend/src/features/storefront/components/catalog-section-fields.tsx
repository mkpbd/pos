import { useMemo, type ComponentType } from 'react'
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { flattenCategoryTree, useCatalogList } from '@/features/catalog/api'
import { OptionPicker, ProductPicker } from '@/features/online-catalog/components/ordered-picker'
import { moveItem, type PickedItem } from '@/features/online-catalog/move'
import { useProductNames } from '@/features/products/api'
import type { AnySectionConfig, ProductSource, ProductTab, SectionConfigs, TabSource } from '@/features/storefront/api'
import type { BannerLinkInputProps } from '@/features/storefront/components/banner-form'
import {
  LIMIT_RANGE,
  MANUAL_ITEM_MAX,
  MAX_TABS,
  PRODUCT_SOURCE_LABELS,
  SECTION_ITEM_KIND,
  TAB_LABEL_MAX,
  TAB_SOURCES,
  usesManualItems,
  type CatalogSectionType,
} from '@/features/storefront/catalog-sections'
import { useT } from '@/i18n/use-i18n'

type Errors = Record<string, string>

type Props = {
  type: CatalogSectionType
  config: AnySectionConfig
  /** B24a: `extra.title` when picking a category fills the section's empty title. */
  onChange: (config: AnySectionConfig, extra?: { title: string }) => void
  /** Hand-picked items; names may be empty for records not yet looked up. */
  items: PickedItem[]
  onItemsChange: (items: PickedItem[]) => void
  errors: Errors
  /** B24a (store builder): the section title, filled with the category's name while empty. */
  title?: string | null
  /** B24a (store builder): a category's store page, filled into an empty "View all" link. */
  categoryUrl?: (id: string) => string | null
  /** B24a (store builder): the link picker for "View all" (default: a plain address box). */
  linkInput?: ComponentType<BannerLinkInputProps>
  /** SGP1: what an empty "View all" link does, where it is not simply left out. */
  viewAllHint?: string
}

const CATEGORY = 'category:'
/** The one "which products" list: these sources, each category, then hand-picked. */
const SOURCE_ORDER: Exclude<ProductSource, 'category' | 'manual'>[] = ['best_sellers', 'new_arrivals', 'on_sale', 'featured']

const range = (min: number, max: number) => Array.from({ length: max - min + 1 }, (_, i) => min + i)

function LimitField({ type, value, onChange, error, label: given }: { type: CatalogSectionType; value: number; onChange: (n: number) => void; error?: string; label?: string }) {
  const t = useT()
  const label = given ?? t('storeAdmin.catalog.howMany')
  const { min, max } = LIMIT_RANGE[type]
  return (
    <FormField label={label} error={error}>
      <Select value={String(value)} onValueChange={(v) => onChange(Number(v))}>
        <SelectTrigger className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
        <SelectContent>{range(min, max).map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent>
      </Select>
    </FormField>
  )
}

function TabsEditor({ tabs, onChange, categories, errors }: { tabs: ProductTab[]; onChange: (tabs: ProductTab[]) => void; categories: { id: string; path: string }[]; errors: Errors }) {
  const t = useT()
  const patch = (i: number, p: Partial<ProductTab>) => onChange(tabs.map((tab, j) => (j === i ? { ...tab, ...p } : tab)))

  return (
    <div className="@container flex flex-col gap-3">
      <span className="text-sm font-medium">{t('storeAdmin.catalog.tabs')}</span>
      {tabs.map((tab, i) => (
        <fieldset key={i} className="grid gap-3 rounded-md border p-3 @sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <legend className="sr-only">{t('storeAdmin.catalog.tab', { n: i + 1 })}</legend>
          <div className="flex flex-col gap-1">
            <Input aria-label={t('storeAdmin.catalog.tabLabel', { n: i + 1 })} placeholder={t('storeAdmin.catalog.tabLabelPlaceholder')} maxLength={TAB_LABEL_MAX} value={tab.label} aria-invalid={errors[`config.tabs.${i}.label`] ? true : undefined} onChange={(e) => patch(i, { label: e.target.value })} />
            {errors[`config.tabs.${i}.label`] && <p className="text-sm text-destructive">{errors[`config.tabs.${i}.label`]}</p>}
          </div>
          <div className="flex flex-col gap-2">
            <Select value={tab.source} onValueChange={(v) => patch(i, { source: v as TabSource })}>
              <SelectTrigger aria-label={t('storeAdmin.catalog.tabProducts', { n: i + 1 })} className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{TAB_SOURCES.map((s) => <SelectItem key={s} value={s}>{PRODUCT_SOURCE_LABELS[s]}</SelectItem>)}</SelectContent>
            </Select>
            {tab.source === 'category' && (
              <Select value={tab.category_id ?? undefined} onValueChange={(id) => patch(i, { category_id: id })}>
                <SelectTrigger aria-label={t('storeAdmin.catalog.tabCategory', { n: i + 1 })} className="w-full"><SelectValue placeholder={t('storeAdmin.menuTree.choose.category')} /></SelectTrigger>
                <SelectContent>{categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.path}</SelectItem>)}</SelectContent>
              </Select>
            )}
            {errors[`config.tabs.${i}.category_id`] && <p className="text-sm text-destructive">{errors[`config.tabs.${i}.category_id`]}</p>}
          </div>
          <div className="flex items-start">
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.catalog.tabMoveUp', { n: i + 1 })} disabled={i === 0} onClick={() => onChange(moveItem(tabs, i, -1))}><ArrowUpIcon /></Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.catalog.tabMoveDown', { n: i + 1 })} disabled={i === tabs.length - 1} onClick={() => onChange(moveItem(tabs, i, 1))}><ArrowDownIcon /></Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.catalog.tabRemove', { n: i + 1 })} onClick={() => onChange(tabs.filter((_, j) => j !== i))}><Trash2Icon /></Button>
          </div>
        </fieldset>
      ))}
      {tabs.length < MAX_TABS && (
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => onChange([...tabs, { label: '', source: 'new_arrivals', category_id: null }])}>
          <PlusIcon data-icon="inline-start" /> {t('storeAdmin.catalog.addTab')}
        </Button>
      )}
      {errors['config.tabs'] && <p className="text-sm text-destructive">{errors['config.tabs']}</p>}
    </div>
  )
}

/** Config and hand-picked items of the product, category and brand homepage sections. */
export function CatalogSectionFields({ type, config, onChange, items, onItemsChange, errors, title, categoryUrl, linkInput, viewAllHint }: Props) {
  const t = useT()
  const kind = SECTION_ITEM_KIND[type]
  const manual = usesManualItems(type, config)
  const needsCategories = type === 'product_carousel' || type === 'product_grid' || type === 'product_tabs' || type === 'category_strip'
  const categoryList = useCatalogList('categories', needsCategories)
  const brandList = useCatalogList('brands', type === 'brand_strip')
  const categories = useMemo(() => flattenCategoryTree(categoryList.data ?? []).filter((c) => c.is_active), [categoryList.data])
  const productNames = useProductNames(kind === 'product' ? items.filter((i) => !i.name).map((i) => i.id) : [])

  // Items kept by id only get their names from the lookups.
  const named = items.map((item): PickedItem => {
    if (item.name) return item
    if (kind === 'product') {
      const found = productNames.get(item.id)
      return { ...item, name: found?.name ?? t('storeAdmin.catalog.productMissing'), image_url: found?.image_url ?? null }
    }
    const source = kind === 'category' ? categories.map((c) => ({ id: c.id, name: c.path })) : (brandList.data ?? [])
    return { ...item, name: source.find((s) => s.id === item.id)?.name ?? (kind === 'category' ? t('storeAdmin.catalog.categoryMissing') : t('storeAdmin.catalog.brandMissing')) }
  })

  if (type === 'product_carousel' || type === 'product_grid') {
    const c = config as SectionConfigs['product_grid']
    // B24a: one list — the sources, each category and hand-picked; a category fills an empty title and "View all".
    const pick = (v: string) => {
      if (!v.startsWith(CATEGORY)) return onChange({ ...c, source: v as ProductSource })
      const id = v.slice(CATEGORY.length)
      const category = categories.find((cat) => cat.id === id)
      const previous = c.source === 'category' && c.category_id ? categories.find((cat) => cat.id === c.category_id) : undefined
      const url = categoryUrl?.(id) ?? null
      const previousUrl = previous ? (categoryUrl?.(previous.id) ?? null) : null
      const next = { ...c, source: 'category' as const, category_id: id }
      // Only an empty value, or the one the previous category filled in, is replaced.
      if (url && (!c.view_all_url || c.view_all_url === previousUrl)) next.view_all_url = url
      const fillTitle = title !== undefined && category && (!title?.trim() || title === previous?.name)
      onChange(next, fillTitle ? { title: category.name } : undefined)
    }
    const LinkInput = linkInput
    return (
      <div className="@container flex flex-col gap-4">
        <div className="grid gap-4 @sm:grid-cols-2">
          <FormField label={t('storeAdmin.catalog.products')} error={errors['config.source'] ?? errors['config.category_id']}>
            <Select value={c.source === 'category' ? (c.category_id ? `${CATEGORY}${c.category_id}` : undefined) : c.source} onValueChange={pick}>
              <SelectTrigger className="w-full" aria-label={t('storeAdmin.catalog.products')}><SelectValue placeholder={t('storeAdmin.menuTree.choose.category')} /></SelectTrigger>
              <SelectContent>
                {SOURCE_ORDER.map((s) => <SelectItem key={s} value={s}>{PRODUCT_SOURCE_LABELS[s]}</SelectItem>)}
                {categories.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>{t('storeAdmin.catalog.categories')}</SelectLabel>
                    {categories.map((cat) => <SelectItem key={cat.id} value={`${CATEGORY}${cat.id}`}>{cat.path}</SelectItem>)}
                  </SelectGroup>
                )}
                <SelectItem value="manual">{PRODUCT_SOURCE_LABELS.manual}</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          {!manual && <LimitField type={type} value={c.limit} onChange={(limit) => onChange({ ...c, limit })} error={errors['config.limit']} label={t('storeAdmin.catalog.numberProducts')} />}
          {type === 'product_grid' && (
            <FormField label={t('storeAdmin.catalog.columns')} error={errors['config.columns']}>
              <Select value={String(c.columns)} onValueChange={(v) => onChange({ ...c, columns: Number(v) as 3 | 4 | 5 })}>
                <SelectTrigger className="w-full" aria-label={t('storeAdmin.catalog.columns')}><SelectValue /></SelectTrigger>
                <SelectContent>{[3, 4, 5].map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent>
              </Select>
            </FormField>
          )}
          {LinkInput ? (
            <LinkInput label={t('storeAdmin.catalog.viewAll')} value={c.view_all_url} onChange={(url) => onChange({ ...c, view_all_url: url || null })} error={errors['config.view_all_url']} hint={viewAllHint ?? t('storeAdmin.catalog.viewAllHint')} />
          ) : (
            <FormField label={t('storeAdmin.catalog.viewAll')} error={errors['config.view_all_url']} hint={viewAllHint ?? t('storeAdmin.catalog.viewAllHint')}>
              <Input spellCheck={false} maxLength={255} value={c.view_all_url ?? ''} onChange={(e) => onChange({ ...c, view_all_url: e.target.value || null })} />
            </FormField>
          )}
        </div>
        {manual && (
          <ProductPicker label={t('storeAdmin.catalog.chosenProducts')} addLabel={t('storeAdmin.catalog.addProduct')} value={named} onChange={onItemsChange} max={MANUAL_ITEM_MAX.product} error={errors.item_ids} hint={t('storeAdmin.catalog.productsHint', { max: MANUAL_ITEM_MAX.product })} />
        )}
      </div>
    )
  }

  if (type === 'product_tabs') {
    const c = config as SectionConfigs['product_tabs']
    return (
      <div className="@container flex flex-col gap-4">
        <TabsEditor tabs={c.tabs} onChange={(tabs) => onChange({ ...c, tabs })} categories={categories} errors={errors} />
        <div className="grid gap-4 @sm:grid-cols-2">
          <LimitField type={type} value={c.limit} onChange={(limit) => onChange({ ...c, limit })} error={errors['config.limit']} label={t('storeAdmin.catalog.perTab')} />
        </div>
      </div>
    )
  }

  if (type === 'category_strip') {
    const c = config as SectionConfigs['category_strip']
    return (
      <div className="@container flex flex-col gap-4">
        <div className="grid gap-4 @sm:grid-cols-2">
          <FormField label={t('storeAdmin.catalog.categories')}>
            <Select value={c.source} onValueChange={(v) => onChange({ ...c, source: v as 'manual' | 'top_level' })}>
              <SelectTrigger className="w-full" aria-label={t('storeAdmin.catalog.categories')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="top_level">{t('storeAdmin.catalog.topLevel')}</SelectItem>
                <SelectItem value="manual">{t('storeAdmin.catalog.handPickedCategories')}</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          {!manual && <LimitField type={type} value={c.limit} onChange={(limit) => onChange({ ...c, limit })} error={errors['config.limit']} label={t('storeAdmin.catalog.numberCategories')} />}
        </div>
        {manual && (
          <OptionPicker
            label={t('storeAdmin.catalog.chosenCategories')}
            addLabel={t('storeAdmin.catalog.addCategory')}
            value={named}
            onChange={onItemsChange}
            options={categories.map((cat) => ({ id: cat.id, name: cat.path }))}
            max={MANUAL_ITEM_MAX.category}
            error={errors.item_ids}
            hint={t('storeAdmin.catalog.categoriesHint', { max: MANUAL_ITEM_MAX.category })}
          />
        )}
      </div>
    )
  }

  const c = config as SectionConfigs['brand_strip']
  return (
    <div className="@container flex flex-col gap-4">
      <div className="grid gap-4 @sm:grid-cols-2">
        <FormField label={t('storeAdmin.catalog.brands')}>
          <Select value={c.source} onValueChange={(v) => onChange({ ...c, source: v as 'manual' | 'all' })}>
            <SelectTrigger className="w-full" aria-label={t('storeAdmin.catalog.brands')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('storeAdmin.catalog.allBrands')}</SelectItem>
              <SelectItem value="manual">{t('storeAdmin.catalog.handPickedBrands')}</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        {!manual && <LimitField type={type} value={c.limit} onChange={(limit) => onChange({ ...c, limit })} error={errors['config.limit']} label={t('storeAdmin.catalog.numberBrands')} />}
      </div>
      {manual && (
        <OptionPicker
          label={t('storeAdmin.catalog.chosenBrands')}
          addLabel={t('storeAdmin.catalog.addBrand')}
          value={named}
          onChange={onItemsChange}
          options={(brandList.data ?? []).filter((b) => b.is_active).map((b) => ({ id: b.id, name: b.name }))}
          max={MANUAL_ITEM_MAX.brand}
          error={errors.item_ids}
          hint={t('storeAdmin.catalog.brandsHint', { max: MANUAL_ITEM_MAX.brand })}
        />
      )}
    </div>
  )
}

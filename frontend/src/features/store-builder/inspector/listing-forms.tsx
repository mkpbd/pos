/*
 * LP1: Content tab forms of a listing page's own parts — what each shows and the box around it.
 * The products, their prices and what a shopper filters by stay the store's own. The choices are
 * the whole listing's (./b14-model.ts); rules: ./listing-model.ts.
 */

import { useId } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { useT } from '@/i18n/use-i18n'
import type { ListingFiltersProps, ListingHeaderProps, ListingPartType, ListingProductsProps, ListingToolbarProps } from '@/storefront/builder/templates/listing-parts'
import type { Element } from '@/storefront/builder/types'
import { COLUMN_DEVICES, columnOptions, FILTER_LAYOUTS, FILTER_OPTIONS, LISTING_DESCRIPTIONS, LISTING_SUBCATEGORIES, PAGINATION_OPTIONS, PER_PAGE_OPTIONS, SORT_OPTIONS } from './b14-model'
import { PART_BOXES } from './checkout-model'
import { FieldError } from './fields'
import { Note } from './form-kit'
import { patch, type AnyElement, type ElementFormProps } from './form-model'
import { FormGroup, FormGroups } from './inspector-group'
import { ChoiceField, ToggleField } from './pickers'

type AllProps = Partial<ListingHeaderProps & ListingFiltersProps & ListingToolbarProps & ListingProductsProps>
type PartNode = AnyElement & { props: AllProps & Record<string, unknown> }
type PartFormProps = ElementFormProps<PartNode>

export function ListingPartForm(given: ElementFormProps<Element>) {
  const t = useT()
  const props = given as unknown as PartFormProps
  const { node, onChange, errors } = props
  const type = node.type as ListingPartType
  const p = node.props
  const filtersId = useId()
  const set = (values: Partial<AllProps>) => patch(node, onChange, values as PartNode['props'])
  const filters = (p.filters ?? {}) as Partial<ListingFiltersProps['filters']>
  const columns = p.columns ?? { desktop: 3, tablet: 3, mobile: 2 }
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['box', 'columns', 'description', 'filters', 'layout', 'pagination', 'per_page', 'sort_default', 'subcategories']}>
        <Note>{t(`builderForms.lp.note.${type}`)}</Note>
        {type === 'listing_header' && (
          <>
            <ToggleField label={t('builderForms.b14.listing.breadcrumbs')} checked={p.show_breadcrumbs ?? true} onChange={(show_breadcrumbs) => set({ show_breadcrumbs })} />
            <ToggleField label={t('builderForms.b14.listing.heading')} hint={t('builderForms.b14.listing.headingHint')} checked={p.show_heading ?? true} onChange={(show_heading) => set({ show_heading })} />
            <ToggleField label={t('builderForms.b14.listing.banner')} hint={t('builderForms.b14.listing.bannerHint')} checked={p.show_banner ?? true} onChange={(show_banner) => set({ show_banner })} />
            <ChoiceField label={t('builderForms.b14.listing.description')} value={p.description ?? 'short'} options={LISTING_DESCRIPTIONS} error={errors.description} onChange={(description) => set({ description })} />
            <ChoiceField
              label={t('builderForms.b14.listing.subcategories')}
              hint={t('builderForms.b14.listing.subcategoriesHint')}
              value={p.subcategories ?? 'chips'}
              options={LISTING_SUBCATEGORIES}
              error={errors.subcategories}
              onChange={(subcategories) => set({ subcategories })}
            />
          </>
        )}
        {type === 'listing_filters' && (
          <>
            <fieldset className="flex flex-col gap-2" data-testid="listing-part-filters">
              <legend className="mb-1 text-sm font-medium">{t('builderForms.b14.listing.filters')}</legend>
              {FILTER_OPTIONS.map(({ key, label }) => {
                const id = `${filtersId}-${key}`
                return (
                  <div key={key} className="flex items-center gap-2">
                    <Checkbox id={id} checked={filters[key] === true} onCheckedChange={(next) => set({ filters: { ...filters, [key]: next === true } as ListingFiltersProps['filters'] })} />
                    <Label htmlFor={id} className="font-normal">
                      {label}
                    </Label>
                  </div>
                )
              })}
              <FieldError message={errors.filters} />
            </fieldset>
            <ChoiceField label={t('builderForms.b14.listing.filterLayout')} hint={t('builderForms.lp.layoutHint')} value={p.layout ?? 'sidebar'} options={FILTER_LAYOUTS} error={errors.layout} onChange={(layout) => set({ layout })} />
          </>
        )}
        {type === 'listing_toolbar' && (
          <>
            <ToggleField label={t('builderForms.b14.listing.count')} checked={p.show_count ?? true} onChange={(show_count) => set({ show_count })} />
            <ToggleField label={t('builderForms.b14.listing.showSort')} checked={p.show_sort ?? true} onChange={(show_sort) => set({ show_sort })} />
            <ToggleField label={t('builderForms.b14.listing.showPerPage')} checked={p.show_per_page ?? true} onChange={(show_per_page) => set({ show_per_page })} />
            <ToggleField label={t('builderForms.b14.listing.showView')} hint={t('builderForms.b14.listing.showViewHint')} checked={p.show_view ?? true} onChange={(show_view) => set({ show_view })} />
          </>
        )}
        {type === 'listing_products' && (
          <>
            <ChoiceField label={t('builderForms.b14.listing.sort')} hint={t('builderForms.b14.listing.sortHint')} value={p.sort_default ?? 'featured'} options={SORT_OPTIONS} error={errors.sort_default} onChange={(sort_default) => set({ sort_default })} />
            <ChoiceField label={t('builderForms.b14.listing.perPage')} value={String(p.per_page ?? 24)} options={PER_PAGE_OPTIONS} error={errors.per_page} onChange={(value) => set({ per_page: Number(value) as ListingProductsProps['per_page'] })} />
            <ChoiceField label={t('builderForms.b14.listing.pagination')} value={p.pagination ?? 'pages'} options={PAGINATION_OPTIONS} error={errors.pagination} onChange={(pagination) => set({ pagination })} />
            <fieldset className="flex flex-col gap-3" data-testid="listing-part-columns">
              <legend className="mb-1 text-sm font-medium">{t('builderForms.b14.listing.columns')}</legend>
              {COLUMN_DEVICES.map(({ device, label }) => (
                <ChoiceField key={device} label={label} value={String(columns[device])} options={columnOptions(device)} onChange={(value) => set({ columns: { ...columns, [device]: Number(value) } })} />
              ))}
              <FieldError message={errors.columns} />
            </fieldset>
          </>
        )}
        {(type === 'listing_filters' || type === 'listing_toolbar') && (
          <ChoiceField label={t('builderForms.cb.boxLabel')} hint={t('builderForms.cb.boxHint')} value={p.box ?? 'filled'} options={PART_BOXES} error={errors.box} onChange={(box) => set({ box })} />
        )}
      </FormGroup>
    </FormGroups>
  )
}

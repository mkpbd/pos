/*
 * Content tab forms of the B14 elements: live text ("Text from this page": what to show, grouped
 * by where it comes from, with the value the sample gives), the product listing (which products,
 * filters, their place, order, products per page and per row), the blog post, the order details
 * and the page-not-found message. Field lists and rules: ./b14-model.ts; the sample: ../template-sample.tsx.
 */

import { useId, useState } from 'react'
import { rich } from '@/lib/i18n/rich'
import { EyeIcon } from 'lucide-react'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useT } from '@/i18n/use-i18n'
import { useCan } from '@/features/auth/use-auth'
import { useStorefrontSettingsQuery } from '@/features/storefront/api'
import { CheckoutFieldsPanel } from '@/features/storefront/components/checkout-fields-panel'
import type { BlogPostBodyElement, CartBodyElement, CheckoutBodyElement, DynamicTextElement, Element, NotFoundMessageElement, OrderSummaryElement, ProductListingElement } from '@/storefront/builder/types'
import { formatDynamicText } from '@/storefront/builder/templates/context'
import type { ProductListingFilters, StoreTemplateKey } from '@/storefront/builder/templates/types'
import { B14_LIMITS, B14_TEXT_LIMITS } from '@/storefront/builder/validate'
import { sampleOptions, useLinkTargetsForSample } from '../store-pages-api'
import { sampleLabel, useTemplateSample } from '../template-sample-state'
import { sampleFieldText } from '../template-sample-text'
import {
  CHECKOUT_CARD_RADII,
  CHECKOUT_INPUT_STYLES,
  CHECKOUT_LABEL_STYLES,
  CHECKOUT_OPTION_STYLES,
  CHECKOUT_SECTION_STYLES,
  COLUMN_DEVICES,
  CURRENT_SCOPE_TEXT,
  FILTER_LAYOUTS,
  FILTER_OPTIONS,
  FORMAT_OPTIONS,
  LISTING_DESCRIPTIONS,
  LISTING_SUBCATEGORIES,
  PAGE_SCOPES,
  PAGINATION_OPTIONS,
  PER_PAGE_OPTIONS,
  SORT_OPTIONS,
  SUMMARY_POSITIONS,
  TAG_OPTIONS,
  columnOptions,
  fieldGroups,
  fieldLabel,
  isListingTemplate,
  toggleId,
} from './b14-model'
import { FieldError } from './fields'
import { Bangla, Note } from './form-kit'
import { patch, type ElementFormProps } from './form-model'
import { OwnAccentField } from './own-accent-field'
import { ChoiceField, ManageLink, TextField, ToggleField } from './pickers'
import { FormGroup, FormGroups } from './inspector-group'
import { SplitButton } from './split-button'

export type B14FormProps<N> = ElementFormProps<N> & {
  /** The store page of a template document (null: a normal page). */
  template: StoreTemplateKey | null
  /** CB1, OP1: takes the checkout form or the order summary apart into its own parts (absent: not offered). */
  onSplit?: () => void
}

/* ----------------------------------------------------------------------------------------------
 * Live text
 * -------------------------------------------------------------------------------------------- */

/** "With the sample: <value>" — what the live text shows now (the editor's sample). */
function LivePreview({ node }: { node: DynamicTextElement }) {
  const t = useT()
  const sample = useTemplateSample()
  const p = node.props
  if (!sample) return null
  const value = sample.context ? formatDynamicText(p.prefix, sampleFieldText(sample.context, p.field, p.format), p.suffix, '') : null
  const what = sample.template && sample.context?.template ? sampleLabel(sample.template, sample.context, sampleOptions(sample.template, undefined, sample.choices), sample.choice) : null
  return (
    <div role="status" aria-live="polite" data-testid="dynamic-preview" className="flex flex-col gap-1 rounded-md border bg-muted/40 p-3 text-sm">
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <EyeIcon className="size-3.5" aria-hidden /> {what ? t('builderForms.b14.preview.sample', { what }) : t('builderForms.b14.preview.store')}
      </span>
      {sample.context === null ? (
        <span className="text-muted-foreground">{t('builderForms.b14.preview.loading')}</span>
      ) : value !== null ? (
        <span className="font-medium break-words" data-testid="dynamic-preview-value">{value}</span>
      ) : p.fallback.trim() !== '' ? (
        <span>
          {rich(t('builderForms.b14.preview.fallback'), { value: <span className="font-medium">{p.fallback}</span> })}
        </span>
      ) : (
        <span>{t('builderForms.b14.preview.empty')}</span>
      )}
    </div>
  )
}

export function DynamicTextForm(props: B14FormProps<DynamicTextElement>) {
  const t = useT()
  const { node, onChange, errors, template } = props
  const p = node.props
  const set = (values: Partial<DynamicTextElement['props']>, key?: string) => patch(node, onChange, values, key)
  const groups = fieldGroups(template)
  const known = groups.some((g) => g.fields.some((f) => f.value === p.field))
  const L = B14_TEXT_LIMITS.dynamic_text
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['fallback', 'field', 'prefix', 'suffix']}>
        <Note>{t('builderForms.b14.dynamic.note')}</Note>
        <FormField label={t('builderForms.b14.dynamic.field')} error={errors.field} hint={template ? undefined : t('builderForms.b14.dynamic.fieldHint')}>
          <Select value={known ? p.field : undefined} onValueChange={(field) => set({ field: field as DynamicTextElement['props']['field'] })}>
            <SelectTrigger className="w-full" aria-label={t('builderForms.b14.dynamic.field')} data-testid="dynamic-field">
              <SelectValue placeholder={known ? undefined : t('builderForms.b14.dynamic.notHere', { field: fieldLabel(p.field) })} />
            </SelectTrigger>
            <SelectContent>
              {groups.map((group) => (
                <SelectGroup key={group.source}>
                  <SelectLabel>{group.label}</SelectLabel>
                  {group.fields.map((field) => (
                    <SelectItem key={field.value} value={field.value}>
                      {field.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <LivePreview node={node} />
        <TextField label={t('builderForms.b14.name.prefix')} hint={t('builderForms.b14.dynamic.prefixHint')} value={p.prefix} max={L.prefix} error={errors.prefix} onChange={(prefix) => set({ prefix }, 'prefix')} />
        <TextField label={t('builderForms.b14.name.suffix')} hint={t('builderForms.b14.dynamic.suffixHint')} value={p.suffix} max={L.suffix} error={errors.suffix} onChange={(suffix) => set({ suffix }, 'suffix')} />
        <TextField
          label={t('builderForms.b14.name.fallback')}
          hint={t('builderForms.b14.dynamic.fallbackHint')}
          value={p.fallback}
          max={L.fallback}
          error={errors.fallback}
          onChange={(fallback) => set({ fallback }, 'fallback')}
        />
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['format', 'tag']}>
        <ChoiceField label={t('builderForms.b14.dynamic.tag')} value={p.tag} options={TAG_OPTIONS} error={errors.tag} hint={t('builderForms.b14.dynamic.tagHint')} onChange={(tag) => set({ tag })} />
        <ChoiceField label={t('builderForms.b14.dynamic.format')} value={p.format} options={FORMAT_OPTIONS} error={errors.format} hint={t('builderForms.b14.dynamic.formatHint')} onChange={(format) => set({ format })} />
      </FormGroup>
      <Bangla
        {...props}
        fields={[
          { name: 'prefix', label: t('builderForms.b14.name.prefix'), base: p.prefix },
          { name: 'suffix', label: t('builderForms.b14.name.suffix'), base: p.suffix },
          { name: 'fallback', label: t('builderForms.b14.name.fallback'), base: p.fallback },
        ]}
      />
    </FormGroups>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Product listing
 * -------------------------------------------------------------------------------------------- */

function IdChecklist({ legend, options, ids, onChange, error, empty, loading }: {
  legend: string
  options: { id: string; label: string }[]
  ids: string[]
  onChange: (ids: string[]) => void
  error?: string
  empty: string
  loading: boolean
}) {
  const t = useT()
  const groupId = useId()
  const [filter, setFilter] = useState('')
  const q = filter.trim().toLowerCase()
  const shown = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options
  const known = new Set(options.map((o) => o.id))
  const gone = loading ? [] : ids.filter((id) => !known.has(id))
  const atMax = ids.length >= B14_LIMITS.scopeIds.max
  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={error ? `${groupId}-error` : undefined}>
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      {loading && <p className="text-sm text-muted-foreground">{t('builderForms.b8a.product.loading')}</p>}
      {!loading && options.length === 0 && <p className="text-sm text-muted-foreground">{empty}</p>}
      {options.length > 8 && <Input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label={t('builderForms.b14.list.find', { list: legend.toLowerCase() })} placeholder={t('builderForms.b14.list.findPlaceholder')} />}
      <div className="flex max-h-56 flex-col gap-2 overflow-y-auto">
        {shown.map((option) => {
          const id = `${groupId}-${option.id}`
          const on = ids.includes(option.id)
          return (
            <div key={option.id} className="flex items-center gap-2">
              <Checkbox id={id} checked={on} disabled={!on && atMax} onCheckedChange={(next) => onChange(toggleId(ids, option.id, next === true))} />
              <Label htmlFor={id} className="font-normal">
                {option.label}
              </Label>
            </div>
          )
        })}
      </div>
      {gone.length > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-amber-300/70 bg-amber-50 p-2 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
          <span>{gone.length === 1 ? t('builderForms.b14.list.goneOne') : t('builderForms.b14.list.goneMany', { count: gone.length })}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(ids.filter((id) => known.has(id)))}>
            {t('builderForms.b14.list.untick')}
          </Button>
        </div>
      )}
      {atMax && <p className="text-sm text-muted-foreground">{t('builderForms.b14.list.max', { max: B14_LIMITS.scopeIds.max })}</p>}
      <span id={`${groupId}-error`}>
        <FieldError message={error} />
      </span>
    </fieldset>
  )
}

export function ProductListingForm(props: B14FormProps<ProductListingElement>) {
  const t = useT()
  const { node, onChange, errors, template } = props
  const p = node.props
  const set = (values: Partial<ProductListingElement['props']>) => patch(node, onChange, values)
  const listing = isListingTemplate(template)
  const scoped = !listing && (p.scope === 'categories' || p.scope === 'brands')
  const targets = useLinkTargetsForSample(scoped)
  const filtersId = useId()
  const filters: ProductListingFilters = p.filters
  const pageScope = PAGE_SCOPES.some((s) => s.value === p.scope) ? p.scope : undefined
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['brand_ids', 'category_ids', 'description', 'filters', 'scope', 'subcategories']}>
        {listing ? (
          <div className="flex flex-col gap-2">
            <Note>{template ? CURRENT_SCOPE_TEXT[template] : null}</Note>
            {p.scope !== 'current' && (
              <>
                <FieldError message={errors.scope} />
                <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => set({ scope: 'current' })}>
                  {t('builderForms.b14.listing.current')}
                </Button>
              </>
            )}
          </div>
        ) : (
          <FormField label={t('builderForms.b14.listing.scope')} error={errors.scope}>
            <Select value={pageScope} onValueChange={(scope) => set({ scope: scope as ProductListingElement['props']['scope'] })}>
              <SelectTrigger className="w-full" aria-label={t('builderForms.b14.listing.scope')} data-testid="listing-scope">
                <SelectValue placeholder={t('builderForms.b14.listing.scopePlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {PAGE_SCOPES.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        )}
        {!listing && p.scope === 'categories' && (
          <IdChecklist
            legend={t('builderForms.b14.listing.categories')}
            options={sampleOptions('category', targets.data)}
            ids={p.category_ids}
            loading={targets.isPending}
            empty={t('builderForms.b14.listing.noCategories')}
            error={errors.category_ids}
            onChange={(category_ids) => set({ category_ids })}
          />
        )}
        {!listing && p.scope === 'brands' && (
          <IdChecklist
            legend={t('builderForms.b14.listing.brands')}
            options={sampleOptions('brand', targets.data)}
            ids={p.brand_ids}
            loading={targets.isPending}
            empty={t('builderForms.b14.listing.noBrands')}
            error={errors.brand_ids}
            onChange={(brand_ids) => set({ brand_ids })}
          />
        )}
        {/* CAT1: the page's own header above the products (the category's banner and subcategories, a brand's description). */}
        {listing && (
          <fieldset className="flex flex-col gap-3" data-testid="listing-header-fields">
            <legend className="mb-1 text-sm font-medium">{t('builderForms.b14.listing.header')}</legend>
            <ToggleField label={t('builderForms.b14.listing.breadcrumbs')} checked={p.show_breadcrumbs ?? false} onChange={(show_breadcrumbs) => set({ show_breadcrumbs })} />
            <ToggleField label={t('builderForms.b14.listing.heading')} hint={t('builderForms.b14.listing.headingHint')} checked={p.show_heading ?? false} onChange={(show_heading) => set({ show_heading })} />
            {template === 'category' && (
              <ToggleField label={t('builderForms.b14.listing.banner')} hint={t('builderForms.b14.listing.bannerHint')} checked={p.show_banner ?? false} onChange={(show_banner) => set({ show_banner })} />
            )}
            {(template === 'category' || template === 'brand') && (
              <ChoiceField label={t('builderForms.b14.listing.description')} value={p.description ?? 'none'} options={LISTING_DESCRIPTIONS} error={errors.description} onChange={(description) => set({ description })} />
            )}
            {template === 'category' && (
              <ChoiceField
                label={t('builderForms.b14.listing.subcategories')}
                hint={t('builderForms.b14.listing.subcategoriesHint')}
                value={p.subcategories ?? 'none'}
                options={LISTING_SUBCATEGORIES}
                error={errors.subcategories}
                onChange={(subcategories) => set({ subcategories })}
              />
            )}
          </fieldset>
        )}
        <fieldset className="flex flex-col gap-2" data-testid="listing-filters">
          <legend className="mb-1 text-sm font-medium">{t('builderForms.b14.listing.filters')}</legend>
          {FILTER_OPTIONS.map(({ key, label }) => {
            const id = `${filtersId}-${key}`
            return (
              <div key={key} className="flex items-center gap-2">
                <Checkbox id={id} checked={filters[key] === true} onCheckedChange={(next) => set({ filters: { ...filters, [key]: next === true } })} />
                <Label htmlFor={id} className="font-normal">
                  {label}
                </Label>
              </div>
            )
          })}
          <FieldError message={errors.filters} />
        </fieldset>
        {listing && props.onSplit && <SplitButton text={t('builderForms.lp.splitText')} onSplit={props.onSplit} />}
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['columns', 'filter_layout', 'pagination', 'per_page', 'sort_default']}>
        <ChoiceField label={t('builderForms.b14.listing.filterLayout')} value={p.filter_layout} options={FILTER_LAYOUTS} error={errors.filter_layout} hint={t('builderForms.b14.listing.filterLayoutHint')} onChange={(filter_layout) => set({ filter_layout })} />
        <ChoiceField label={t('builderForms.b14.listing.sort')} value={p.sort_default} options={SORT_OPTIONS} error={errors.sort_default} hint={t('builderForms.b14.listing.sortHint')} onChange={(sort_default) => set({ sort_default })} />
        <ChoiceField label={t('builderForms.b14.listing.perPage')} value={String(p.per_page)} options={PER_PAGE_OPTIONS} error={errors.per_page} onChange={(value) => set({ per_page: Number(value) })} />
        <ChoiceField label={t('builderForms.b14.listing.pagination')} value={p.pagination} options={PAGINATION_OPTIONS} error={errors.pagination} onChange={(pagination) => set({ pagination })} />
        <fieldset className="flex flex-col gap-3" data-testid="listing-columns">
          <legend className="mb-1 text-sm font-medium">{t('builderForms.b14.listing.columns')}</legend>
          {COLUMN_DEVICES.map(({ device, label }) => (
            <ChoiceField
              key={device}
              label={label}
              value={String(p.columns[device])}
              options={columnOptions(device)}
              onChange={(value) => set({ columns: { ...p.columns, [device]: Number(value) } as ProductListingElement['props']['columns'] })}
            />
          ))}
          <FieldError message={errors.columns} />
        </fieldset>
        <ToggleField label={t('builderForms.b14.listing.count')} checked={p.show_count} onChange={(show_count) => set({ show_count })} />
        <ToggleField label={t('builderForms.b14.listing.showSort')} checked={p.show_sort ?? true} onChange={(show_sort) => set({ show_sort })} />
        <ToggleField label={t('builderForms.b14.listing.showPerPage')} checked={p.show_per_page ?? true} onChange={(show_per_page) => set({ show_per_page })} />
        <ToggleField label={t('builderForms.b14.listing.showView')} hint={t('builderForms.b14.listing.showViewHint')} checked={p.show_view ?? true} onChange={(show_view) => set({ show_view })} />
        <Note>{t('builderForms.b14.listing.note')}</Note>
      </FormGroup>
    </FormGroups>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Blog post, order details, page not found
 * -------------------------------------------------------------------------------------------- */

export function BlogPostBodyForm(props: B14FormProps<BlogPostBodyElement>) {
  const t = useT()
  const { node, onChange } = props
  const p = node.props
  const set = (values: Partial<BlogPostBodyElement['props']>) => patch(node, onChange, values)
  return (
    <div className="flex flex-col gap-4">
      <Note>{t('builderForms.b14.blog.note')}</Note>
      {props.onSplit && <SplitButton text={t('builderForms.pp.splitText.post')} onSplit={props.onSplit} />}
      <ToggleField label={t('builderForms.b14.blog.cover')} checked={p.show_cover} onChange={(show_cover) => set({ show_cover })} />
      <ToggleField label={t('builderForms.b14.blog.meta')} checked={p.show_meta} onChange={(show_meta) => set({ show_meta })} />
      <ToggleField label={t('builderForms.b14.blog.share')} checked={p.show_share} onChange={(show_share) => set({ show_share })} />
      <ToggleField label={t('builderForms.b14.blog.related')} checked={p.show_related} onChange={(show_related) => set({ show_related })} />
      <ManageLink to="/content/blog">{t('builderForms.b14.blog.manage')}</ManageLink>
    </div>
  )
}

type OrderProps = OrderSummaryElement['props'] & { show_items?: boolean }

export function OrderSummaryForm(props: B14FormProps<OrderSummaryElement>) {
  const t = useT()
  const { node, onChange } = props
  const p = node.props as OrderProps
  const set = (values: Partial<OrderProps>) => patch(node, onChange, values as Partial<OrderSummaryElement['props']>)
  return (
    <div className="flex flex-col gap-4">
      <Note>{t('builderForms.b14.order.note')}</Note>
      {props.onSplit && <SplitButton text={t('builderForms.op.splitText')} onSplit={props.onSplit} />}
      <ToggleField label={t('builderForms.b14.order.timeline')} hint={t('builderForms.b14.order.timelineHint')} checked={p.show_timeline} onChange={(show_timeline) => set({ show_timeline })} />
      <ToggleField label={t('builderForms.b14.order.items')} checked={p.show_items !== false} onChange={(show_items) => set({ show_items })} />
      <ToggleField label={t('builderForms.b14.order.address')} checked={p.show_address} onChange={(show_address) => set({ show_address })} />
      <ToggleField label={t('builderForms.b14.order.delivery')} checked={p.show_delivery} onChange={(show_delivery) => set({ show_delivery })} />
      <Note>{t('builderForms.b14.order.payNote')}</Note>
    </div>
  )
}

export function NotFoundMessageForm(props: B14FormProps<NotFoundMessageElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const set = (values: Partial<NotFoundMessageElement['props']>, key?: string) => patch(node, onChange, values, key)
  const L = B14_TEXT_LIMITS.not_found_message
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['heading', 'text']}>
        <TextField label={t('builderForms.b14.name.heading')} hint={t('builderForms.b14.notFound.headingHint')} value={p.heading} max={L.heading} error={errors.heading} onChange={(heading) => set({ heading }, 'heading')} />
        <TextField label={t('builderForms.common.text')} multiline hint={t('builderForms.b14.notFound.textHint')} value={p.text} max={L.text} error={errors.text} onChange={(text) => set({ text }, 'text')} />
        {props.onSplit && <SplitButton text={t('builderForms.pp.splitText.notFound')} onSplit={props.onSplit} />}
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={[]}>
        <ToggleField label={t('builderForms.b14.notFound.search')} checked={p.show_search} onChange={(show_search) => set({ show_search })} />
        <ToggleField label={t('builderForms.b14.notFound.links')} checked={p.show_links} onChange={(show_links) => set({ show_links })} />
        <Note>{t('builderForms.b14.notFound.note')}</Note>
      </FormGroup>
      <Bangla
        {...props}
        fields={[
          { name: 'heading', label: t('builderForms.b14.name.heading'), base: p.heading },
          { name: 'text', label: t('builderForms.common.text'), base: p.text, kind: 'textarea' },
        ]}
      />
    </FormGroups>
  )
}

/* ----------------------------------------------------------------------------------------------
 * B23c: the cart and the checkout — layout and look only (their logic is the store's)
 * -------------------------------------------------------------------------------------------- */

type SummaryProps = { summary_position: CartBodyElement['props']['summary_position']; sticky_summary: boolean }

function SummaryFields({ props, errors, set }: { props: SummaryProps; errors: Record<string, string | undefined>; set: (values: Partial<SummaryProps>) => void }) {
  const t = useT()
  return (
    <>
      <ChoiceField label={t('builderForms.b14.summary.position')} value={props.summary_position} options={SUMMARY_POSITIONS} error={errors.summary_position} onChange={(summary_position) => set({ summary_position })} />
      <ToggleField label={t('builderForms.b14.summary.sticky')} checked={props.sticky_summary} onChange={(sticky_summary) => set({ sticky_summary })} />
    </>
  )
}

export function CartBodyForm(props: B14FormProps<CartBodyElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const set = (values: Partial<CartBodyElement['props']>) => patch(node, onChange, values)
  return (
    <div className="flex flex-col gap-4">
      <Note>{t('builderForms.b14.cart.note')}</Note>
      <SummaryFields props={p} errors={errors} set={set} />
      <ToggleField label={t('builderForms.b14.cart.coupon')} hint={t('builderForms.b14.cart.couponHint')} checked={p.show_coupon} onChange={(show_coupon) => set({ show_coupon })} />
      <ToggleField label={t('builderForms.b14.cart.continue')} checked={p.show_continue} onChange={(show_continue) => set({ show_continue })} />
      {props.onSplit && <SplitButton text={t('builderForms.cp.splitText')} onSplit={props.onSplit} />}
      <Note>{t('builderForms.b14.safe.note')}</Note>
    </div>
  )
}

export function CheckoutBodyForm(props: B14FormProps<CheckoutBodyElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const set = (values: Partial<CheckoutBodyElement['props']>, key?: string) => patch(node, onChange, values, key)
  return (
    <div className="flex flex-col gap-4">
      <Note>{t('builderForms.b14.checkout.note')}</Note>
      {props.onSplit && <SplitButton text={t('builderForms.cb.splitText')} onSplit={props.onSplit} />}
      <ChoiceField label={t('builderForms.b14.checkout.delivery')} value={p.delivery_style ?? 'cards'} options={CHECKOUT_OPTION_STYLES} error={errors.delivery_style} onChange={(delivery_style) => set({ delivery_style })} />
      <ChoiceField label={t('builderForms.b14.checkout.payment')} value={p.payment_style ?? 'cards'} options={CHECKOUT_OPTION_STYLES} error={errors.payment_style} onChange={(payment_style) => set({ payment_style })} />
      <ToggleField label={t('builderForms.b14.checkout.icons')} hint={t('builderForms.b14.checkout.iconsHint')} checked={p.show_icons ?? false} onChange={(show_icons) => set({ show_icons })} />
      <OwnAccentField
        label={t('builderForms.b14.checkout.ownColour')}
        hint={t('builderForms.b14.checkout.ownColourHint')}
        colorLabel={t('builderForms.b14.checkout.colour')}
        value={p.accent_color ?? null}
        error={errors.accent_color}
        onChange={(accent_color) => set({ accent_color }, 'accent_color')}
      />
      <ChoiceField label={t('builderForms.b14.checkout.sections')} value={p.section_style ?? 'filled'} options={CHECKOUT_SECTION_STYLES} error={errors.section_style} onChange={(section_style) => set({ section_style })} />
      {/* CF3: the boxes' corners, shadow and colour, the input boxes and where the field names go. */}
      {/* Corners, shadow and colour are the boxes': "no box, only a line" has none. */}
      {(p.section_style ?? 'filled') !== 'plain' && (
        <>
          <ChoiceField label={t('builderForms.b14.checkout.cardRadius')} value={p.card_radius ?? 'theme'} options={CHECKOUT_CARD_RADII} error={errors.card_radius} onChange={(card_radius) => set({ card_radius })} />
          <ToggleField label={t('builderForms.b14.checkout.cardShadow')} checked={p.card_shadow ?? false} onChange={(card_shadow) => set({ card_shadow })} />
          <OwnAccentField
            label={t('builderForms.b14.checkout.cardColour')}
            hint={t('builderForms.b14.checkout.cardColourHint')}
            colorLabel={t('builderForms.b14.checkout.colour')}
            value={p.card_color ?? null}
            error={errors.card_color}
            initial="#ffffff"
            onChange={(card_color) => set({ card_color }, 'card_color')}
          />
        </>
      )}
      <ChoiceField label={t('builderForms.b14.checkout.inputStyle')} value={p.input_style ?? 'outlined'} options={CHECKOUT_INPUT_STYLES} error={errors.input_style} onChange={(input_style) => set({ input_style })} />
      <ChoiceField label={t('builderForms.b14.checkout.labelStyle')} hint={t('builderForms.b14.checkout.labelStyleHint')} value={p.label_style ?? 'above'} options={CHECKOUT_LABEL_STYLES} error={errors.label_style} onChange={(label_style) => set({ label_style })} />
      <SummaryFields props={p} errors={errors} set={set} />
      <ToggleField label={t('builderForms.b14.checkout.steps')} hint={t('builderForms.b14.checkout.stepsHint')} checked={p.show_steps ?? true} onChange={(show_steps) => set({ show_steps })} />
      <ToggleField label={t('builderForms.b14.checkout.coupon')} hint={t('builderForms.b14.checkout.couponHint')} checked={p.show_coupon ?? true} onChange={(show_coupon) => set({ show_coupon })} />
      <ToggleField label={t('builderForms.b14.checkout.editCart')} checked={p.show_edit_cart ?? true} onChange={(show_edit_cart) => set({ show_edit_cart })} />
      <ToggleField label={t('builderForms.b14.checkout.notesOpen')} hint={t('builderForms.b14.checkout.notesOpenHint')} checked={p.notes_open ?? false} onChange={(notes_open) => set({ notes_open })} />
      <ToggleField label={t('builderForms.b14.checkout.mobileBar')} hint={t('builderForms.b14.checkout.mobileBarHint')} checked={p.mobile_bar ?? true} onChange={(mobile_bar) => set({ mobile_bar })} />
      <ToggleField label={t('builderForms.b14.checkout.trust')} checked={p.show_trust ?? true} onChange={(show_trust) => set({ show_trust })} />
      {(p.show_trust ?? true) && (
        <TextField
          label={t('builderForms.b14.checkout.trustText')}
          hint={t('builderForms.b14.checkout.trustTextHint')}
          value={p.trust_text ?? ''}
          max={B14_TEXT_LIMITS.checkout_body.trust_text}
          error={errors.trust_text}
          onChange={(trust_text) => set({ trust_text }, 'trust_text')}
        />
      )}
      {(p.show_trust ?? true) && <Bangla {...props} fields={[{ name: 'trust_text', label: t('builderForms.b14.checkout.trustText'), base: p.trust_text ?? '' }]} />}
      <CheckoutFieldsSettings />
      <Note>{t('builderForms.b14.checkout.choicesNote')}</Note>
      <ManageLink to="/storefront/shipping">{t('builderForms.b17.delivery.manage')}</ManageLink>
      <ManageLink to="/storefront/payments">{t('builderForms.b17.payment.manage')}</ManageLink>
      <Note>{t('builderForms.b14.safe.note')}</Note>
    </div>
  )
}

/**
 * CF2: the checkout's fields — which are asked, their names and the store's own fields. They are
 * store settings (the same panel as Settings → Checkout), so they apply at once, not on Publish.
 */
export function CheckoutFieldsSettings() {
  const t = useT()
  const id = useId()
  const can = useCan()
  const settings = useStorefrontSettingsQuery()
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3 border-t pt-4" data-testid="builder-checkout-fields">
      <h3 id={`${id}-title`} className="text-sm font-semibold">{t('builderForms.b14.checkout.fields')}</h3>
      <Note>{t('builderForms.b14.checkout.fieldsNote')}</Note>
      {settings.data ? (
        <CheckoutFieldsPanel settings={settings.data} canManage={can('storefront.manage')} />
      ) : settings.isError ? (
        <p role="alert" className="text-sm text-destructive">{t('builderForms.b14.checkout.fieldsError')}</p>
      ) : (
        <p className="text-sm text-muted-foreground">{t('builderForms.b14.checkout.fieldsLoading')}</p>
      )}
    </section>
  )
}

/* ---------------------------------------------------------------------------------------------- */

/** The B14 form for a node, or null for other types. */
export function B14Form(props: B14FormProps<Element>) {
  const pass = <N,>() => props as unknown as B14FormProps<N>
  switch (props.node.type as string) {
    case 'dynamic_text':
      return <DynamicTextForm {...pass<DynamicTextElement>()} />
    case 'product_listing':
      return <ProductListingForm {...pass<ProductListingElement>()} />
    case 'blog_post_body':
      return <BlogPostBodyForm {...pass<BlogPostBodyElement>()} />
    case 'order_summary':
      return <OrderSummaryForm {...pass<OrderSummaryElement>()} />
    case 'not_found_message':
      return <NotFoundMessageForm {...pass<NotFoundMessageElement>()} />
    case 'cart_body':
      return <CartBodyForm {...pass<CartBodyElement>()} />
    case 'checkout_body':
      return <CheckoutBodyForm {...pass<CheckoutBodyElement>()} />
    default:
      return null
  }
}

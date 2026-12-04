/*
 * B22b: Content tab forms of the product page blocks (product layouts only). Each block draws the
 * product of the page it is on; these are its options (contract §1.3: all optional, defaults as
 * the registry's). The quick-buy bar is a page setting (./inspector.tsx PageSettings).
 */

import { useId } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { PRODUCT_ELEMENT_TYPES } from '@/storefront/builder/registry'
import type {
  Element,
  ProductBuyElement,
  ProductDetailsElement,
  ProductDetailsSectionKey,
  ProductGalleryElement,
  ProductMetaElement,
  ProductMetaField,
  ProductPriceElement,
  ProductRatingElement,
  ProductRecentlyViewedElement,
  ProductRelatedElement,
  ProductTitleElement,
} from '@/storefront/builder/types'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { FieldError } from './fields'
import { Bangla, Note } from './form-kit'
import { patch, type AnyElement, type ElementFormProps } from './form-model'
import { ChoiceField, TextField, ToggleField } from './pickers'
import { translationLimit } from './validate'

export const PRODUCT_TYPES: ReadonlySet<string> = new Set(PRODUCT_ELEMENT_TYPES)

const META_FIELDS: readonly { value: ProductMetaField; label: AdminMessageKey }[] = [
  { value: 'sku', label: 'builderInspector.productForm.sku' },
  { value: 'category', label: 'builderInspector.chart.category' },
  { value: 'brand', label: 'builderInspector.productForm.brand' },
  { value: 'stock', label: 'builderInspector.productForm.stock' },
]

const DETAIL_SECTIONS: readonly { value: ProductDetailsSectionKey; label: AdminMessageKey }[] = [
  { value: 'description', label: 'builderInspector.seo.description' },
  { value: 'specifications', label: 'builderInspector.productForm.specifications' },
  { value: 'reviews', label: 'builderInspector.productForm.reviews' },
  { value: 'questions', label: 'builderInspector.productForm.questions' },
]

const ALL_SECTIONS = DETAIL_SECTIONS.map((s) => s.value)

/** What the blocks without options show. */
const ABOUT: Record<string, AdminMessageKey> = {
  product_breadcrumbs: 'builderInspector.productForm.about.breadcrumbs',
  product_short_description: 'builderInspector.productForm.about.shortDescription',
  product_wishlist: 'builderInspector.productForm.about.wishlist',
  product_share: 'builderInspector.productForm.about.share',
  product_frequently_bought: 'builderInspector.productForm.about.frequentlyBought',
}

/** Ticks in a fixed order; at least one stays ticked. */
function ChecksField<V extends string>({ legend, options, value, onChange, error, testId }: { legend: string; options: readonly { value: V; label: AdminMessageKey }[]; value: readonly V[]; onChange: (value: V[]) => void; error?: string; testId: string }) {
  const t = useT()
  const id = useId()
  return (
    <fieldset className="flex flex-col gap-2" data-testid={testId}>
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      {options.map((option) => {
        const on = value.includes(option.value)
        const only = on && value.length === 1
        return (
          <div key={option.value} className="flex items-center gap-2">
            <Checkbox
              id={`${id}-${option.value}`}
              checked={on}
              disabled={only}
              onCheckedChange={(next) => onChange(options.map((o) => o.value).filter((v) => (v === option.value ? next === true : value.includes(v))))}
            />
            <Label htmlFor={`${id}-${option.value}`} className="font-normal">
              {t(option.label)}
            </Label>
          </div>
        )
      })}
      <FieldError message={error} />
    </fieldset>
  )
}

/** An optional heading over a product list (empty = the store's standard words). */
function ListTitleForm(props: ElementFormProps<ProductRelatedElement | ProductRecentlyViewedElement>) {
  const { node, onChange, errors } = props
  const t = useT()
  const max = translationLimit(node.type, 'title') ?? 120
  const standard = t(node.type === 'product_related' ? 'builderInspector.productForm.related' : 'builderInspector.productForm.recent')
  return (
    <>
      <TextField
        label={t('builderInspector.page.title')}
        hint={t('builderInspector.productForm.standardHint', { standard })}
        value={node.props.title ?? ''}
        max={max}
        error={errors.title}
        onChange={(title) => patch(node as AnyElement, onChange as never, { title: title === '' ? null : title }, 'title')}
      />
      <Bangla {...(props as unknown as ElementFormProps<AnyElement>)} fields={[{ name: 'title', label: t('builderInspector.page.title'), base: node.props.title ?? '' }]} />
    </>
  )
}

export function ProductForm(props: ElementFormProps<Element>) {
  const { node, onChange, errors } = props
  const t = useT()
  const set = (values: Record<string, unknown>) => patch(node as AnyElement, onChange as never, values)
  const intro = <Note>{t('builderInspector.productForm.intro')}</Note>

  switch (node.type) {
    case 'product_gallery': {
      const p = (node as ProductGalleryElement).props
      return (
        <div className="flex flex-col gap-4">
          {intro}
          <ChoiceField
            label={t('builderInspector.productForm.thumbs')}
            value={p.thumbnails ?? 'bottom'}
            options={[
              { value: 'bottom', label: t('builderInspector.productForm.thumbs.bottom') },
              { value: 'left', label: t('builderInspector.productForm.thumbs.left') },
              { value: 'none', label: t('builderInspector.productForm.thumbs.none') },
            ]}
            error={errors.thumbnails}
            hint={t('builderInspector.productForm.thumbsHint')}
            onChange={(thumbnails) => set({ thumbnails })}
          />
          <ToggleField label={t('builderInspector.productForm.zoom')} checked={p.zoom ?? true} onChange={(zoom) => set({ zoom })} hint={t('builderInspector.productForm.zoomHint')} />
          <ToggleField label={t('builderInspector.productForm.badges')} checked={p.badges ?? true} onChange={(badges) => set({ badges })} />
        </div>
      )
    }
    case 'product_title': {
      const p = (node as ProductTitleElement).props
      return (
        <div className="flex flex-col gap-4">
          {intro}
          <ChoiceField
            label={t('builderInspector.productForm.level')}
            value={p.tag ?? 'h1'}
            options={[
              { value: 'h1', label: t('builderInspector.productForm.h1') },
              { value: 'h2', label: t('builderInspector.productForm.h2') },
            ]}
            error={errors.tag}
            hint={t('builderInspector.productForm.levelHint')}
            onChange={(tag) => set({ tag })}
          />
        </div>
      )
    }
    case 'product_rating': {
      const p = (node as ProductRatingElement).props
      return (
        <div className="flex flex-col gap-4">
          {intro}
          <ToggleField label={t('builderInspector.productForm.count')} checked={p.show_count ?? true} onChange={(show_count) => set({ show_count })} hint={t('builderInspector.productForm.countHint')} />
        </div>
      )
    }
    case 'product_price': {
      const p = (node as ProductPriceElement).props
      return (
        <div className="flex flex-col gap-4">
          {intro}
          <ToggleField label={t('builderInspector.productForm.savings')} checked={p.show_savings ?? true} onChange={(show_savings) => set({ show_savings })} hint={t('builderInspector.productForm.savingsHint')} />
        </div>
      )
    }
    case 'product_buy': {
      const p = (node as ProductBuyElement).props
      return (
        <div className="flex flex-col gap-4">
          <Note>{t('builderInspector.productForm.buyNote')}</Note>
          <ToggleField label={t('builderInspector.order.quantity')} checked={p.show_quantity ?? true} onChange={(show_quantity) => set({ show_quantity })} />
          <ToggleField label={t('builderInspector.productForm.whatsapp')} checked={p.show_whatsapp ?? true} onChange={(show_whatsapp) => set({ show_whatsapp })} hint={t('builderInspector.productForm.whatsappHint')} />
          <ToggleField label={t('builderInspector.productForm.fullWidth')} checked={p.full_width_button ?? false} onChange={(full_width_button) => set({ full_width_button })} />
        </div>
      )
    }
    case 'product_meta': {
      const p = (node as ProductMetaElement).props
      return (
        <div className="flex flex-col gap-4">
          {intro}
          <ChecksField legend={t('builderInspector.productForm.show')} testId="product-meta-fields" options={META_FIELDS} value={p.fields ?? ['sku', 'category']} error={errors.fields} onChange={(fields) => set({ fields })} />
        </div>
      )
    }
    case 'product_details': {
      const p = (node as ProductDetailsElement).props
      return (
        <div className="flex flex-col gap-4">
          {intro}
          <ChoiceField
            label={t('builderInspector.group.layout')}
            value={p.layout ?? 'tabs'}
            options={[
              { value: 'tabs', label: t('builderInspector.productForm.tabs') },
              { value: 'accordion', label: t('builderInspector.productForm.accordion') },
              { value: 'stacked', label: t('builderInspector.productForm.stacked') },
            ]}
            error={errors.layout}
            onChange={(layout) => set({ layout })}
          />
          <ChecksField legend={t('builderInspector.productForm.parts')} testId="product-details-sections" options={DETAIL_SECTIONS} value={p.sections ?? ALL_SECTIONS} error={errors.sections} onChange={(sections) => set({ sections })} />
          <p className="text-xs text-muted-foreground">{t('builderInspector.productForm.partsHint')}</p>
        </div>
      )
    }
    case 'product_related':
    case 'product_recently_viewed':
      return (
        <div className="flex flex-col gap-4">
          {intro}
          <ListTitleForm {...(props as ElementFormProps<ProductRelatedElement | ProductRecentlyViewedElement>)} />
        </div>
      )
    default:
      return (
        <div className="flex flex-col gap-4">
          {intro}
          {ABOUT[node.type] && <p className="text-sm text-muted-foreground">{t(ABOUT[node.type]!)}</p>}
          <p className="text-sm text-muted-foreground">{t('builderInspector.productForm.nothing')}</p>
        </div>
      )
  }
}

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
import { FieldError } from './fields'
import { Bangla, Note } from './form-kit'
import { patch, type AnyElement, type ElementFormProps } from './form-model'
import { ChoiceField, TextField, ToggleField } from './pickers'
import { translationLimit } from './validate'

export const PRODUCT_TYPES: ReadonlySet<string> = new Set(PRODUCT_ELEMENT_TYPES)

const META_FIELDS: readonly { value: ProductMetaField; label: string }[] = [
  { value: 'sku', label: 'SKU' },
  { value: 'category', label: 'Category' },
  { value: 'brand', label: 'Brand' },
  { value: 'stock', label: 'Stock (in stock / sold out)' },
]

const DETAIL_SECTIONS: readonly { value: ProductDetailsSectionKey; label: string }[] = [
  { value: 'description', label: 'Description' },
  { value: 'specifications', label: 'Specifications' },
  { value: 'reviews', label: 'Reviews' },
  { value: 'questions', label: 'Questions' },
]

const ALL_SECTIONS = DETAIL_SECTIONS.map((s) => s.value)

/** What the blocks without options show. */
const ABOUT: Record<string, string> = {
  product_breadcrumbs: 'Shows where the product sits in your shop: Home › its category › the product.',
  product_short_description: 'Shows the product’s short summary (set on the product’s online listing). Nothing shows when it has none.',
  product_wishlist: 'Shoppers save the product to their wishlist.',
  product_share: 'Shoppers share the product on Facebook, WhatsApp, Messenger and more.',
  product_frequently_bought: 'Shows the products often bought with this one (set on the product’s online listing), added to the cart together.',
}

/** Ticks in a fixed order; at least one stays ticked. */
function ChecksField<V extends string>({ legend, options, value, onChange, error, testId }: { legend: string; options: readonly { value: V; label: string }[]; value: readonly V[]; onChange: (value: V[]) => void; error?: string; testId: string }) {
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
              {option.label}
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
  const max = translationLimit(node.type, 'title') ?? 120
  const standard = node.type === 'product_related' ? '“You may also like”' : '“Recently viewed”'
  return (
    <>
      <TextField
        label="Title"
        hint={`Leave empty to show ${standard}.`}
        value={node.props.title ?? ''}
        max={max}
        error={errors.title}
        onChange={(title) => patch(node as AnyElement, onChange as never, { title: title === '' ? null : title }, 'title')}
      />
      <Bangla {...(props as unknown as ElementFormProps<AnyElement>)} fields={[{ name: 'title', label: 'Title', base: node.props.title ?? '' }]} />
    </>
  )
}

export function ProductForm(props: ElementFormProps<Element>) {
  const { node, onChange, errors } = props
  const set = (values: Record<string, unknown>) => patch(node as AnyElement, onChange as never, values)
  const intro = <Note>This block shows the product of the page it is on. The canvas shows it with the product chosen under “Preview with”.</Note>

  switch (node.type) {
    case 'product_gallery': {
      const p = (node as ProductGalleryElement).props
      return (
        <div className="flex flex-col gap-4">
          {intro}
          <ChoiceField
            label="Small photos"
            value={p.thumbnails ?? 'bottom'}
            options={[
              { value: 'bottom', label: 'Below the photo' },
              { value: 'left', label: 'Left of the photo' },
              { value: 'none', label: 'None (dots and swipe)' },
            ]}
            error={errors.thumbnails}
            hint="On phones the small photos always sit below."
            onChange={(thumbnails) => set({ thumbnails })}
          />
          <ToggleField label="Zoom on the photo" checked={p.zoom ?? true} onChange={(zoom) => set({ zoom })} hint="Shoppers see details up close." />
          <ToggleField label="Badges (Sale, New …)" checked={p.badges ?? true} onChange={(badges) => set({ badges })} />
        </div>
      )
    }
    case 'product_title': {
      const p = (node as ProductTitleElement).props
      return (
        <div className="flex flex-col gap-4">
          {intro}
          <ChoiceField
            label="Heading level"
            value={p.tag ?? 'h1'}
            options={[
              { value: 'h1', label: 'Main heading (H1)' },
              { value: 'h2', label: 'Heading 2' },
            ]}
            error={errors.tag}
            hint="Keep the product name as the page’s main heading unless another block is."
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
          <ToggleField label="Number of reviews" checked={p.show_count ?? true} onChange={(show_count) => set({ show_count })} hint="Next to the stars, e.g. “(12 reviews)”." />
        </div>
      )
    }
    case 'product_price': {
      const p = (node as ProductPriceElement).props
      return (
        <div className="flex flex-col gap-4">
          {intro}
          <ToggleField label="The saving on a sale" checked={p.show_savings ?? true} onChange={(show_savings) => set({ show_savings })} hint="The old price and how much shoppers save." />
        </div>
      )
    }
    case 'product_buy': {
      const p = (node as ProductBuyElement).props
      return (
        <div className="flex flex-col gap-4">
          <Note>Options, quantity and Add to cart (Notify me when sold out). A product page holds one Buy block; the quick-buy bar follows it.</Note>
          <ToggleField label="Quantity" checked={p.show_quantity ?? true} onChange={(show_quantity) => set({ show_quantity })} />
          <ToggleField label="Order on WhatsApp button" checked={p.show_whatsapp ?? true} onChange={(show_whatsapp) => set({ show_whatsapp })} hint="Shows when your store has a WhatsApp number." />
          <ToggleField label="Full-width Add to cart" checked={p.full_width_button ?? false} onChange={(full_width_button) => set({ full_width_button })} />
        </div>
      )
    }
    case 'product_meta': {
      const p = (node as ProductMetaElement).props
      return (
        <div className="flex flex-col gap-4">
          {intro}
          <ChecksField legend="What to show" testId="product-meta-fields" options={META_FIELDS} value={p.fields ?? ['sku', 'category']} error={errors.fields} onChange={(fields) => set({ fields })} />
        </div>
      )
    }
    case 'product_details': {
      const p = (node as ProductDetailsElement).props
      return (
        <div className="flex flex-col gap-4">
          {intro}
          <ChoiceField
            label="Layout"
            value={p.layout ?? 'tabs'}
            options={[
              { value: 'tabs', label: 'Tabs' },
              { value: 'accordion', label: 'Open and close (accordion)' },
              { value: 'stacked', label: 'One below the other' },
            ]}
            error={errors.layout}
            onChange={(layout) => set({ layout })}
          />
          <ChecksField legend="Parts" testId="product-details-sections" options={DETAIL_SECTIONS} value={p.sections ?? ALL_SECTIONS} error={errors.sections} onChange={(sections) => set({ sections })} />
          <p className="text-xs text-muted-foreground">A part without content (no specifications, reviews switched off) doesn’t show.</p>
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
          {ABOUT[node.type] && <p className="text-sm text-muted-foreground">{ABOUT[node.type]}</p>}
          <p className="text-sm text-muted-foreground">It has nothing to set here; change its look in the Style tab.</p>
        </div>
      )
  }
}

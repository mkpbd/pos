import { fields, needed, windowButtons, windowHead, windowPart, type PageParts } from '@/features/app-designs/parts'

/*
 * U5b: the windows of the Catalog page (features/app-designs/windows.ts). Categories, brands, units
 * and tax rates share one window for a small record (./catalog-record-dialog.tsx), which the product
 * form also opens to add one on the way (features/products/components/quick-add-dialog.tsx): a
 * design shows there too. An input's id is its name in the form.
 */

const buttons = windowButtons({ cancel: 'appDesigns.field.cancel', submit: needed('appDesigns.field.submit', { words: false }) })

/** The title is the page's own ("New category", "Edit Rice"). */
const record = (inputs: Parameters<typeof fields>[0]): PageParts => ({
  header: windowHead('live', false),
  form: windowPart('appDesigns.part.windowForm', fields(inputs), { required: true }),
  footer: buttons,
})

export const categoryWindowParts = record({
  name: needed('catalog.field.name'),
  parent_id: 'catalog.field.parent',
  description: 'catalog.field.description',
  is_active: 'catalog.field.active',
})

export const brandWindowParts = record({
  name: needed('catalog.field.name'),
  description: 'catalog.field.description',
  is_active: 'catalog.field.active',
})

export const unitWindowParts = record({
  name: needed('catalog.field.name'),
  code: needed('catalog.field.code'),
  allow_decimal: 'catalog.field.allowDecimal',
  // Its help text says why it is locked, when it is.
  base_unit_id: { label: 'catalog.field.baseUnit', help: undefined },
  conversion_factor: 'catalog.field.factor',
  is_active: 'catalog.field.active',
})

export const taxWindowParts = record({
  name: needed('catalog.field.name'),
  rate: needed('catalog.field.rate'),
  is_active: 'catalog.field.active',
})

/** One attribute with its values (./attributes-section.tsx). The list of values is one item. */
export const attributeWindowParts: PageParts = {
  header: windowHead('live'),
  form: windowPart(
    'appDesigns.part.windowForm',
    {
      ...fields({
        name: needed('catalog.attributes.name'),
        slug: 'catalog.attributes.slug',
        // The server asks for both with every new attribute.
        display: needed('catalog.attributes.shownAs'),
        is_filterable: needed('catalog.attributes.filterable'),
      }),
      values: { label: 'catalog.attributes.values', required: true, words: false, fixed: true },
    },
    { required: true },
  ),
  footer: buttons,
}

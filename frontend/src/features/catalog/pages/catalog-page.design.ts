import { header, inPlace, list, needed, tabs, type PageParts } from '@/features/app-designs/parts'
import type { AdminMessageKey } from '@/i18n/types'

/** A tab's list: its button and search box above it, its columns between the name and the row buttons. */
const section = (label: AdminMessageKey, create: AdminMessageKey, columns: Record<string, AdminMessageKey>) => list({
  create: inPlace(create),
  search: inPlace('appDesigns.field.search'),
  name: needed('catalog.col.name'),
  ...columns,
  actions: needed('catalog.actions', { words: false }),
}, { label, gap: 0 })

const use = { products: 'catalog.col.products', status: 'catalog.status' } as const

/** /catalog */
export const catalogParts: PageParts = {
  header: header(),
  tabs: tabs({
    categories: needed('catalog.tab.categories'),
    brands: 'catalog.tab.brands',
    units: 'catalog.tab.units',
    taxes: 'catalog.tab.taxes',
    attributes: 'catalog.tab.attributes',
  }),
  categories: section('catalog.tab.categories', 'catalog.categories.new', { description: 'catalog.col.description', ...use }),
  brands: section('catalog.tab.brands', 'catalog.brands.new', { description: 'catalog.col.description', ...use }),
  units: section('catalog.tab.units', 'catalog.units.new', { code: 'catalog.col.code', conversion: 'catalog.col.conversion', fractions: 'catalog.col.fractions', ...use }),
  taxes: section('catalog.tab.taxes', 'catalog.taxRates.new', { rate: 'catalog.col.rate', ...use }),
  attributes: section('catalog.tab.attributes', 'catalog.attributes.new', {
    shown_as: 'catalog.attributes.shownAs',
    values: 'catalog.attributes.col.values',
    filter: 'catalog.attributes.col.filter',
    products: 'catalog.col.products',
  }),
}

import { header, inPlace, list, needed, tabs, type PageParts } from '@/features/app-designs/parts'

/** One table for both (`ListingTable`). */
const table = list({
  heading: inPlace('appDesigns.field.title'),
  note: inPlace('appDesigns.field.description'),
  name: needed('onlineCatalog.web.col.name'),
  address: 'onlineCatalog.web.col.address',
  on_store: 'onlineCatalog.web.col.onStore',
  actions: needed('onlineCatalog.web.col.actions', { words: false }),
}, { gap: 0 })

/** /storefront/categories */
export const webCategoriesParts: PageParts = {
  header: header(),
  tabs: tabs(),
  table,
}

/** /storefront/brands */
export const webBrandsParts: PageParts = {
  header: header(),
  tabs: tabs(),
  table,
}

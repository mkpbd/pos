import { fields, header, inPlace, list, needed, tabs, windowButtons, windowHead, windowPart, wordless, type PageParts } from '@/features/app-designs/parts'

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

/*
 * U5b: the windows of the two pages, for what the store shows of one category or brand. An input's
 * id is its name in the form. The title says the record's name. The help texts of the address and of
 * the two texts for search engines are live (the address as it will be, a counter).
 */
const listing = (pictures: Parameters<typeof fields>[0], description: Parameters<typeof fields>[0]): PageParts => ({
  header: windowHead('live'),
  form: windowPart(
    'appDesigns.part.windowForm',
    {
      ...fields({
        // The server asks for it with every save.
        is_visible: needed('onlineCatalog.web.visibleLabel'),
        slug: { label: 'onlineCatalog.listing.webAddress', help: undefined },
        ...pictures,
      }),
      ai_writer: wordless('onlineCatalog.ai.button'),
      ...fields({
        ...description,
        seo_title: { label: 'onlineCatalog.listing.seoTitle', help: undefined },
        seo_description: { label: 'onlineCatalog.listing.metaDescription', help: undefined },
      }),
      translations: wordless('appDesigns.field.translations'),
    },
    { required: true },
  ),
  footer: windowButtons({ cancel: 'appDesigns.field.cancel', submit: needed('appDesigns.field.submit', { words: false }) }),
})

export const webCategoryWindowParts = listing(
  { image_media_id: { label: 'onlineCatalog.web.image', help: undefined }, banner_media_id: { label: 'onlineCatalog.web.banner', help: undefined } },
  { description_html: { label: 'onlineCatalog.web.description', help: undefined } },
)

export const webBrandWindowParts = listing({ logo_media_id: { label: 'onlineCatalog.web.logo', help: undefined } }, { description: { label: 'onlineCatalog.web.description', help: undefined } })

import { fields, header, inPlace, needed, part, values, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/** The online store card: the main part of this page, and one part of the product's own page. */
export const onlineListing = part('products.editor.nav.online', {
  heading: inPlace('appDesigns.field.heading'),
  intro: inPlace('appDesigns.field.intro'),
  view_on_store: inPlace('onlineCatalog.listing.viewOnStore'),
  // Its sections change places among each other.
  ...values({
    publishing: needed('onlineCatalog.listing.publishing'),
    texts: 'onlineCatalog.listing.addressAndText',
    video_url: 'onlineCatalog.listing.video',
    badges: 'onlineCatalog.listing.badges',
    specifications: 'onlineCatalog.listing.specifications',
    variants: { label: 'onlineCatalog.listing.variants', help: true },
    size_guide_id: { label: 'onlineCatalog.listing.sizeGuide', help: true },
    related: 'onlineCatalog.listing.related',
    frequently_bought: 'onlineCatalog.listing.boughtTogether',
    seo: 'onlineCatalog.listing.searchEngines',
    translations: wordless('appDesigns.field.translations'),
  }),
  // What stands in them keeps its place there.
  ...fields({
    is_published: needed('onlineCatalog.listing.published', { fixed: true }),
    is_featured: inPlace('onlineCatalog.listing.featured'),
    published_at: inPlace('onlineCatalog.listing.publishFrom'),
    unpublished_at: inPlace('onlineCatalog.listing.unpublishAt'),
    is_new_until: inPlace('onlineCatalog.listing.newUntil'),
    sort_weight: inPlace('onlineCatalog.listing.sortWeight'),
  }),
  ai_texts: wordless('onlineCatalog.listing.aiDescriptions', { fixed: true }),
  ...fields({
    slug: inPlace('onlineCatalog.listing.webAddress', { help: undefined }),
    short_description: inPlace('onlineCatalog.listing.shortDescription', { help: undefined }),
    description_html: inPlace('onlineCatalog.listing.webDescription', { help: undefined }),
  }),
  add_specification: needed('onlineCatalog.listing.addSpecification', { fixed: true }),
  ai_seo: wordless('onlineCatalog.listing.aiSeo', { fixed: true }),
  ...fields({
    seo_title: inPlace('onlineCatalog.listing.seoTitle', { help: undefined }),
    seo_description: inPlace('onlineCatalog.listing.metaDescription', { help: undefined }),
  }),
  save: needed('onlineCatalog.listing.save', { fixed: true }),
})

/** /products/:productId/online-store */
export const productListingParts: PageParts = {
  header: header({ back: wordless('onlineCatalog.listing.back', { fixed: true }) }),
  online: { ...onlineListing, required: true },
}
export const productListingLayout: PageLayout = { width: '64rem' }

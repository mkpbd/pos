import { header, part, tabs, type PageParts } from '@/features/app-designs/parts'

/** /storefront/banners */
export const bannersParts: PageParts = {
  header: header(),
  tabs: tabs(),
  // A card for each place that shows banners (`BANNER_PLACEMENTS`).
  table: part('appDesigns.part.list', {
    hero_slider: 'storeAdmin.placement.hero_slider',
    home_promo: 'storeAdmin.placement.home_promo',
    popup: 'storeAdmin.placement.popup',
  }, { required: true }),
}

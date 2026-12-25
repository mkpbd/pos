import { header, inPlace, list, needed, tabs, type PageParts } from '@/features/app-designs/parts'

/** /storefront/size-guides */
export const sizeGuidesParts: PageParts = {
  header: header(),
  tabs: tabs(),
  table: list({
    heading: inPlace('appDesigns.field.listTitle'),
    note: inPlace('appDesigns.field.description'),
    create: inPlace('storeAdmin.sizeGuides.new'),
    name: needed('storeAdmin.sizeGuides.colName'),
    title: 'storeAdmin.sizeGuides.colTitle',
    categories: 'storeAdmin.sizeGuides.colCategories',
    window: 'storeAdmin.sizeGuides.window',
    products: 'storeAdmin.sizeGuides.colProducts',
    updated: 'storeAdmin.sizeGuides.colUpdated',
    actions: needed('storeAdmin.sizeGuides.colActions', { words: false }),
  }, { gap: 0 }),
}

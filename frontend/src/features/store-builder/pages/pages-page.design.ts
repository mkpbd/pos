import { header, inPlace, part, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /storefront/pages */
export const storePagesParts: PageParts = {
  header: header(),
  tabs: tabs(),
  // The screen's groups and the buttons that jump to them (`GROUPS`).
  table: part('appDesigns.part.list', {
    heading: inPlace('appDesigns.field.title'),
    note: inPlace('appDesigns.field.description'),
    import: inPlace('appDesigns.field.import'),
    guide: wordless('appDesigns.storePages.guide'),
    looks: wordless('appDesigns.storePages.looks'),
    pages: 'appDesigns.storePages.pages',
    store: 'appDesigns.storePages.store',
    parts: 'appDesigns.storePages.parts',
    globals: 'appDesigns.storePages.globals',
    shop: 'appDesigns.storePages.shop',
    popups: 'appDesigns.storePages.popups',
  }, { required: true }),
}

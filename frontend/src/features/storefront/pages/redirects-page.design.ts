import { header, inPlace, list, needed, part, tabs, type PageParts } from '@/features/app-designs/parts'

/** /storefront/redirects */
export const redirectsParts: PageParts = {
  header: header(),
  tabs: tabs(),
  table: list({
    heading: inPlace('appDesigns.field.title'),
    note: inPlace('appDesigns.field.description'),
    download: inPlace('storeAdmin.redirects.download'),
    create: inPlace('storeAdmin.redirects.add'),
    search: inPlace('appDesigns.field.search'),
    show: inPlace('storeAdmin.redirects.show', { words: false }),
    old: needed('storeAdmin.redirects.old'),
    new: 'storeAdmin.redirects.new',
    kind: 'storeAdmin.redirects.kind',
    added: 'storeAdmin.redirects.colAdded',
    used: 'storeAdmin.redirects.colUsed',
    actions: needed('storeAdmin.domains.actions', { words: false }),
  }, { gap: 8 }),
  test: part('storeAdmin.redirects.testTitle'),
  note: part('appDesigns.part.note', {}, { gap: 0 }),
}

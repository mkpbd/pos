import { filters, header, list, needed, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /inventory/locations */
export const locationsParts: PageParts = {
  header: header({
    generate: 'inventory.locations.generate',
    create: 'inventory.locations.add',
  }),
  tabs: tabs(),
  filters: filters({
    store: wordless('inventory.col.store'),
  }),
  table: list({
    code: needed('inventory.locations.code'),
    name: 'inventory.locations.name',
    zone: 'inventory.locations.zone',
    order: 'inventory.locations.order',
    products_here: 'inventory.locations.productsHere',
    actions: needed('inventory.actions', { words: false }),
  }),
}

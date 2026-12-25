import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /inventory/serials */
export const serialsParts: PageParts = {
  header: header(),
  tabs: tabs(),
  filters: filters({
    search: 'appDesigns.field.search',
    status: wordless('inventory.col.status'),
    store: wordless('inventory.col.store'),
    product: wordless('inventory.col.product'),
    clear: 'inventory.clearFilters',
  }),
  table: list({
    serial: needed('inventory.serials.serial'),
    product: 'inventory.col.product',
    status: 'inventory.col.status',
    store: 'inventory.col.store',
    updated: 'inventory.col.updated',
  }),
  pagination,
}

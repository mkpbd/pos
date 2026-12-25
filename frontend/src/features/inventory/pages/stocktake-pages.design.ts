import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /inventory/stocktakes */
export const stocktakesParts: PageParts = {
  header: header({
    create: 'inventory.stocktakes.new',
  }),
  tabs: tabs(),
  filters: filters({
    status: wordless('inventory.col.status'),
    store: wordless('inventory.col.store'),
    clear: 'inventory.allStores',
  }),
  table: list({
    number: needed('inventory.col.number'),
    status: 'inventory.col.status',
    store: 'inventory.col.store',
    scope: 'inventory.stocktakes.scopeCol',
    counted: 'inventory.adjustments.counted',
    started: 'inventory.stocktakes.started',
    posted: 'inventory.col.posted',
  }),
  pagination,
}

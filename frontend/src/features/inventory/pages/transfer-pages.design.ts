import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /inventory/transfers */
export const transfersParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    request_stock: 'inventory.transfers.requestStock',
    create: 'inventory.newTransfer',
  }),
  tabs: tabs(),
  filters: filters({
    status: wordless('inventory.col.status'),
    direction: wordless('inventory.transfers.direction'),
  }),
  table: list({
    number: needed('inventory.col.number'),
    route: 'inventory.transfers.route',
    status: 'inventory.col.status',
    dispatched: 'inventory.transfers.dispatched',
    actions: needed('inventory.actions', { words: false }),
  }),
  pagination,
}

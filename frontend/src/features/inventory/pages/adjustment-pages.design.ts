import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /inventory/adjustments */
export const adjustmentsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    create: 'inventory.newAdjustment',
  }),
  tabs: tabs(),
  filters: filters({
    status: wordless('inventory.col.status'),
    reason: wordless('inventory.col.reason'),
    waiting: wordless('appDesigns.inventory.waiting'),
  }),
  table: list({
    number: needed('inventory.col.number'),
    reason: 'inventory.col.reason',
    store: 'inventory.col.store',
    status: 'inventory.col.status',
    lines: 'inventory.col.lines',
    posted: 'inventory.col.posted',
  }),
  pagination,
}

import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /inventory/assemblies */
export const assembliesParts: PageParts = {
  header: header({
    create: 'inventory.assemblies.new',
  }),
  tabs: tabs(),
  filters: filters({
    store: wordless('inventory.col.store'),
    kind: wordless('inventory.assemblies.kindCol'),
    kit: wordless('inventory.assemblies.kit'),
    dates: wordless('appDesigns.field.dates'),
    search: 'appDesigns.field.search',
  }),
  table: list({
    number: needed('inventory.col.number'),
    date: 'inventory.col.date',
    store: 'inventory.col.store',
    kind: 'inventory.assemblies.kindCol',
    kit: 'inventory.assemblies.kit',
    quantity: 'inventory.col.quantity',
    total_cost: 'inventory.assemblies.totalCost',
  }),
  pagination,
}

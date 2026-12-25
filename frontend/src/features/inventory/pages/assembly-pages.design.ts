import { filters, header, list, needed, pagination, part, tabs, values, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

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

/** /inventory/assemblies/:assemblyId */
export const assemblyParts: PageParts = {
  header: header({
    back: wordless('inventory.assemblies.back'),
    kind: wordless('inventory.assemblies.kindCol'),
  }),
  details: part('inventory.details', values({
    kit: needed('inventory.assemblies.kit'),
    quantity: needed('inventory.assemblies.kitsMade'),
    store: 'inventory.col.store',
    posted: 'inventory.col.posted',
    kit_batch: 'inventory.assemblies.kitBatch',
    kit_batches: 'inventory.assemblies.kitBatches',
    kit_unit_cost: 'inventory.assemblies.kitUnitCost',
    total_cost: 'inventory.assemblies.totalCost',
    notes: 'inventory.notes',
  }), { required: true }),
  lines: list({
    component: needed('inventory.assemblies.component'),
    used: needed('inventory.assemblies.used'),
    returned: needed('inventory.assemblies.returned'),
    batches: 'inventory.assemblies.batches',
    unit_cost: 'inventory.lines.unitCost',
    total: 'inventory.total',
  }, { label: 'inventory.assemblies.lines' }),
}

export const assemblyLayout: PageLayout = { width: '64rem' }

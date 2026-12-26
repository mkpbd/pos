import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** The heading of the stock pages (`Header` in ./stock-page.tsx). */
const stockHeader = header({
  export: wordless('appDesigns.field.export'),
  import: 'appDesigns.field.import',
  transfer: 'inventory.newTransfer',
  create: 'inventory.newAdjustment',
})

/** /inventory */
export const stockParts: PageParts = {
  header: stockHeader,
  tabs: tabs(),
  filters: filters({
    search: 'appDesigns.field.search',
    store: wordless('inventory.col.store'),
    location: wordless('inventory.col.location'),
    clear_store: 'inventory.stock.clearStore',
    low_only: 'inventory.stock.lowOnly',
  }),
  table: list({
    select: wordless('appDesigns.field.select'),
    product: needed('inventory.col.product'),
    store: 'inventory.col.store',
    location: 'inventory.col.location',
    on_hand: 'inventory.col.onHand',
    reorder_at: 'inventory.col.reorderAt',
    value: 'inventory.col.value',
    history: wordless('inventory.stock.historyColumn'),
  }),
  pagination,
}

/** /inventory/batches */
export const batchesParts: PageParts = {
  header: stockHeader,
  tabs: tabs(),
  filters: filters({
    expiring_within: 'inventory.batches.expiringWithin',
  }),
  table: list({
    product: needed('inventory.col.product'),
    batch: needed('inventory.col.batch'),
    expires: 'inventory.col.expires',
    store: 'inventory.col.store',
    quantity: 'inventory.col.quantity',
  }),
}

/** /inventory/valuation */
export const valuationParts: PageParts = {
  header: stockHeader,
  tabs: tabs(),
  filters: filters({
    as_of: 'inventory.valuation.asOf',
  }),
  table: list({
    store: needed('inventory.col.store'),
    products: 'inventory.col.products',
    value: 'inventory.col.value',
  }),
}

/** /inventory/movements */
export const movementsParts: PageParts = {
  header: stockHeader,
  tabs: tabs(),
  filters: filters({
    product: wordless('inventory.col.product'),
    store: wordless('inventory.col.store'),
    clear_store: 'inventory.stock.clearStore',
    type: wordless('inventory.col.type'),
    from: wordless('inventory.movements.from'),
    to: wordless('inventory.movements.to'),
  }),
  table: list({
    when: needed('inventory.col.when'),
    type: 'inventory.col.type',
    product: needed('inventory.col.product'),
    store: 'inventory.col.store',
    change: 'inventory.col.change',
    balance: 'inventory.col.balance',
    document: 'inventory.col.document',
  }),
  pagination,
}

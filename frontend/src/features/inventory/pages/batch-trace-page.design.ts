import { header, inPlace, list, needed, part, tabs, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

const heading = inPlace('appDesigns.field.listTitle')

/** Till sales and web orders say the same of a sale. */
const buyers = {
  heading,
  document: needed('inventory.col.document'),
  date: 'inventory.col.date',
  store: 'inventory.col.store',
  customer: 'inventory.trace.customer',
  phone: 'inventory.trace.phone',
  quantity: 'inventory.col.quantity',
} as const

/** /inventory/batches/:batchId */
export const batchTraceParts: PageParts = {
  header: header({
    back: wordless('inventory.trace.back'),
    product: inPlace('inventory.col.product', { words: false }),
    state: needed('inventory.col.status', { words: false }),
    lift: inPlace('inventory.trace.lift', { required: true }),
    recall: inPlace('inventory.trace.recall', { required: true }),
  }),
  recall: part('inventory.recalls.table', {
    recalled: wordless('inventory.recalls.recalled'),
    texted: wordless('inventory.recalls.texted'),
    lifted: wordless('inventory.recalls.lifted'),
  }),
  summary: part('appDesigns.part.summary', {
    received: 'inventory.trace.received',
    sold: 'inventory.trace.sold',
    returned: 'inventory.trace.returned',
    written_off: 'inventory.trace.writtenOff',
    on_hand: 'inventory.col.onHand',
  }),
  // Each tab has something to show; who does not want one leaves out its button. A list stands 20 px below them.
  tabs: tabs({
    in: needed('inventory.trace.tab.in'),
    now: 'inventory.trace.tab.now',
    moves: 'inventory.trace.tab.moves',
    out: 'inventory.trace.tab.out',
  }, { required: true, gap: 4 }),
  receipts: list({
    heading,
    document: needed('inventory.col.document'),
    date: 'inventory.col.date',
    supplier: 'inventory.trace.supplier',
    store: 'inventory.col.store',
    accepted: 'inventory.trace.accepted',
  }, { label: 'inventory.trace.receipts' }),
  per_store: list({
    heading,
    store: needed('inventory.col.store'),
    quantity: needed('inventory.col.quantity'),
  }, { label: 'inventory.trace.perStore' }),
  moves: list({
    heading,
    type: 'inventory.col.type',
    document: needed('inventory.col.document'),
    date: 'inventory.col.date',
    store: 'inventory.col.store',
    reason: 'inventory.trace.reasonSupplier',
    change: 'inventory.col.change',
  }, { label: 'inventory.trace.moves' }),
  till_sales: list({
    note: inPlace('appDesigns.part.note'),
    ...buyers,
  }, { label: 'inventory.trace.tillSales' }),
  web_orders: list(buyers, { label: 'inventory.trace.webOrders', required: undefined }),
  returns: list({
    heading,
    document: needed('inventory.col.document'),
    type: 'inventory.col.type',
    date: 'inventory.col.date',
    store: 'inventory.col.store',
    quantity: 'inventory.col.quantity',
  }, { label: 'inventory.trace.returns', required: undefined }),
}
export const batchTraceLayout: PageLayout = { width: '72rem' }

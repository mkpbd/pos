import { card, filters, header, inPlace, list, needed, pagination, part, row, tabs, values, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/** /returns */
export const saleReturnsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
  }),
  tabs: tabs({
    returns: needed('returns.tab.returns'),
    reasons: 'returns.tab.reasons',
  }),
  filters: filters({
    search: 'appDesigns.field.search',
    status: wordless('returns.filterStatus'),
  }, { gap: 0 }),
  table: list({
    return: needed('returns.col.return'),
    invoice: 'returns.col.invoice',
    customer: 'returns.col.customer',
    requested: 'returns.col.requested',
    total: 'returns.col.total',
    status: 'returns.col.status',
  }, { gap: 0 }),
  pagination,
  reasons: list({
    create: inPlace('returns.reasons.new'),
    reason: needed('returns.reasons.col.reason'),
    restock: 'returns.reasons.col.restock',
    status: 'returns.reasons.col.status',
    actions: needed('returns.reasons.col.actions', { words: false }),
  }, { label: 'returns.tab.reasons', gap: 0 }),
}

/** /returns/:returnId */
export const saleReturnParts: PageParts = {
  header: header({
    back: inPlace('returns.detail.back', { words: false }),
    status: inPlace('returns.col.status', { required: true, words: false }),
    exchange: inPlace('returns.exchange'),
    reject: needed('returns.detail.reject'),
    approve: needed('returns.detail.approve'),
  }),
  details: part('products.editor.details', values({
    invoice: 'returns.detail.invoice',
    exchanged_for: 'returns.detail.exchangedFor',
    customer: 'returns.detail.customer',
    reason: 'returns.detail.reason',
    store: 'returns.detail.store',
    requested: 'returns.detail.requested',
    decided: needed('procurement.approvals.col.decision', { words: false }),
    notes: 'returns.detail.notes',
  }), { required: true }),
  lines: list({
    item: needed('returns.line.item'),
    quantity: needed('returns.line.qty'),
    // Approving puts it back on the shelf, or not.
    stock: needed('returns.line.stock'),
    tax: 'returns.line.tax',
    amount: needed('returns.line.amount'),
  }, { label: 'purchasing.order.items' }),
  totals: card('returns.totals.title', {
    subtotal: 'returns.totals.subtotal',
    tax: 'returns.totals.tax',
    total: needed('returns.totals.total'),
    credited: 'returns.totals.credited',
    refunded: 'returns.totals.refunded',
  }, { required: true }),
  refunds: part('returns.refunds.title', {
    heading: inPlace('appDesigns.field.heading'),
    settlement: inPlace('returns.settlement', { words: false }),
  }),
}

export const saleReturnLayout: PageLayout = { width: '64rem', rows: [row('phone', [50, 'totals'], [50, 'refunds'])] }

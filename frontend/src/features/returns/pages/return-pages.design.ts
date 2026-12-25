import { filters, header, inPlace, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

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

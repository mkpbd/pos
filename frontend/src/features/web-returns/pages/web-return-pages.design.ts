import { filters, header, list, needed, pagination, part, wordless, type PageParts } from '@/features/app-designs/parts'

/** /web-returns */
export const webReturnsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
  }),
  views: part('webReturns.list.statusTabs'),
  filters: filters({
    search: 'appDesigns.field.search',
    reason: wordless('webReturns.filter.reason'),
    requested_by: wordless('webReturns.filter.requestedBy'),
    dates: wordless('webOrders.list.dates'),
    sort: wordless('webOrders.list.sort'),
    range: wordless('appDesigns.field.dates'),
    clear: 'webOrders.filter.clear',
  }),
  table: list({
    select: wordless('appDesigns.field.select'),
    return: needed('webReturns.col.return'),
    order: 'webOrders.col.order',
    customer: 'webOrders.col.customer',
    requested: 'webReturns.col.requested',
    refund: 'webOrders.detail.refund',
    status: 'webOrders.col.status',
    actions: needed('webOrders.col.actions', { words: false }),
  }),
  pagination,
}

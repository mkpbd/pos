import { filters, header, inPlace, list, needed, pagination, part, wordless, type PageParts } from '@/features/app-designs/parts'

/** /web-orders */
export const webOrdersParts: PageParts = {
  header: header({
    create: 'webOrders.board.newOrder',
    export: wordless('appDesigns.field.export'),
  }),
  views: part('webOrders.board.statusTabs'),
  filters: filters({
    search: inPlace('appDesigns.field.search'),
    payment_method: wordless('webOrders.filter.paymentMethod'),
    courier: wordless('webOrders.filter.courier'),
    district: wordless('webOrders.filter.district'),
    source: wordless('webOrders.filter.source'),
    dates: wordless('webOrders.list.dates'),
    sort: wordless('webOrders.list.sort'),
    range: wordless('appDesigns.field.dates'),
    clear: inPlace('webOrders.filter.clear'),
  }),
  table: list({
    select: wordless('appDesigns.field.select'),
    order: needed('webOrders.col.order'),
    placed: 'webOrders.col.placed',
    customer: 'webOrders.col.customer',
    payment: 'webOrders.col.payment',
    total: 'webOrders.col.total',
    status: 'webOrders.col.status',
    actions: needed('webOrders.col.actions', { words: false }),
  }),
  pagination,
}

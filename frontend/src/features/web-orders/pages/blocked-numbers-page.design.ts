import { filters, header, list, needed, pagination, type PageParts } from '@/features/app-designs/parts'

/** /web-orders/blocked-numbers */
export const blockedNumbersParts: PageParts = {
  header: header({
    create: 'webOrders.blocked.add',
  }),
  filters: filters({
    search: 'appDesigns.field.search',
  }),
  table: list({
    number: needed('webOrders.blocked.number'),
    reason: 'webOrders.form.reason',
    by: 'webOrders.blocked.by',
    on: 'webOrders.blocked.on',
    actions: needed('webOrders.blocked.actions', { words: false }),
  }),
  pagination,
}

import { filters, header, list, needed, pagination, part, wordless, type PageParts } from '@/features/app-designs/parts'

/** /cod-remittances */
export const codRemittancesParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    create: 'cod.list.new',
  }),
  outstanding: part('cod.outstanding.title'),
  filters: filters({
    search: 'appDesigns.field.search',
    courier: wordless('webOrders.filter.courier'),
    dates: wordless('webOrders.list.dates'),
    sort: wordless('webOrders.list.sort'),
    from: 'cod.list.receivedFrom',
    to: 'webOrders.filter.to',
    clear: 'webOrders.filter.clear',
  }),
  summary: part('appDesigns.part.summary', {
    count: 'cod.list.count',
    gross: 'cod.col.gross',
    fee: 'cod.col.fee',
    net: 'cod.col.net',
  }),
  table: list({
    remittance: needed('cod.col.remittance'),
    courier: 'webOrders.detail.courier',
    reference: 'cod.col.reference',
    received: 'cod.col.received',
    gross: 'cod.col.gross',
    fee: 'cod.col.fee',
    net: 'cod.col.net',
  }),
  pagination,
}

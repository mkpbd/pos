import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /purchasing/orders */
export const purchaseOrdersParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    create: 'purchasing.orders.new',
  }),
  tabs: tabs(),
  filters: filters({
    search: 'appDesigns.field.search',
    status: wordless('purchasing.filter.status'),
    supplier: wordless('purchasing.col.supplier'),
  }),
  table: list({
    number: needed('purchasing.col.number'),
    supplier: 'purchasing.col.supplier',
    store: 'purchasing.col.store',
    status: 'purchasing.col.status',
    ordered: 'purchasing.col.ordered',
    total: 'purchasing.col.total',
  }),
  pagination,
}

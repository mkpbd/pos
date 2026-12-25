import { filters, header, inPlace, list, needed, pagination, part, wordless, type PageParts } from '@/features/app-designs/parts'

/** /sales */
export const salesParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    open_pos: 'sales.openPos',
  }),
  day: filters({ day: needed('sales.day') }, { label: 'sales.day' }),
  summary: part('appDesigns.part.summary', {
    sales: 'sales.summary.sales',
    revenue: 'sales.summary.revenue',
    gross_profit: 'sales.summary.grossProfit',
    discounts: 'sales.summary.discounts',
    due: 'sales.summary.due',
    by_method: inPlace('sales.summary.byMethod', { words: false }),
  }),
  filters: filters({
    search: 'appDesigns.field.search',
    status: wordless('sales.filterStatus'),
  }),
  table: list({
    invoice: needed('sales.col.invoice'),
    time: 'sales.col.time',
    customer: 'sales.col.customer',
    cashier: 'sales.col.cashier',
    total: 'sales.col.total',
    due: 'sales.col.due',
  }),
  pagination,
}

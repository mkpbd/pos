import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /purchasing/rfqs */
export const rfqsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    create: 'procurement.rfqs.new',
  }),
  tabs: tabs(),
  filters: filters({
    status: wordless('procurement.rfqs.statusAria'),
    search: 'appDesigns.field.search',
  }),
  table: list({
    number: needed('procurement.col.number'),
    title: 'procurement.field.title',
    reply_by: 'procurement.field.replyBy',
    quotes: 'procurement.rfqs.col.quotes',
    status: 'procurement.col.status',
  }),
  pagination,
}

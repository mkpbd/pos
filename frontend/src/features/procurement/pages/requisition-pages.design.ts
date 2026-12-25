import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /purchasing/requisitions */
export const requisitionsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    create: 'procurement.requisitions.new',
  }),
  tabs: tabs(),
  filters: filters({
    status: wordless('procurement.requisitions.statusAria'),
    search: 'appDesigns.field.search',
  }),
  table: list({
    number: needed('procurement.col.number'),
    store: 'procurement.requisitions.col.store',
    requested_by: 'procurement.field.requestedBy',
    needed_by: 'procurement.field.neededBy',
    status: 'procurement.col.status',
    estimate: 'procurement.col.estimate',
  }),
  pagination,
}

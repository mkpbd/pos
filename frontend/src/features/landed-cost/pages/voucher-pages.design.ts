import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /purchasing/landed-costs */
export const landedCostsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    create: 'landedCost.new',
  }),
  tabs: tabs(),
  filters: filters({
    status: wordless('landedCost.statusTabs'),
    search: 'appDesigns.field.search',
  }),
  table: list({
    number: needed('landedCost.col.number'),
    billed_by: 'landedCost.col.billedBy',
    date: 'landedCost.col.date',
    bill_no: 'landedCost.col.billNo',
    receipts: 'landedCost.col.receipts',
    total: 'landedCost.col.total',
    status: 'landedCost.col.status',
  }),
  pagination,
}

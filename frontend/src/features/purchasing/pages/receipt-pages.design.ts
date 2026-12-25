import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /purchasing/receipts */
export const receiptsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    create: 'purchasing.receipts.receive',
  }),
  tabs: tabs(),
  filters: filters({
    search: 'appDesigns.field.search',
    status: wordless('purchasing.receipts.which'),
    supplier: wordless('purchasing.col.supplier'),
  }),
  table: list({
    number: needed('purchasing.col.number'),
    supplier: 'purchasing.col.supplier',
    invoice: 'purchasing.col.invoice',
    date: 'purchasing.col.date',
    due: 'purchasing.col.due',
    total: 'purchasing.col.total',
  }),
  pagination,
}

/** /purchasing/returns */
export const purchaseReturnsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    create: 'purchasing.return.newDirect',
  }),
  tabs: tabs(),
  filters: filters({
    search: 'appDesigns.field.search',
    supplier: wordless('purchasing.col.supplier'),
  }),
  table: list({
    number: needed('purchasing.col.number'),
    supplier: 'purchasing.col.supplier',
    reason: 'purchasing.col.reason',
    receipt: 'purchasing.col.receipt',
    credit: 'purchasing.col.credit',
  }),
  pagination,
}

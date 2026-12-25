import { header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /purchasing/supplier-refunds */
export const supplierRefundsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    create: 'purchasing.money.recordRefund',
  }),
  tabs: tabs(),
  table: list({
    number: needed('purchasing.col.number'),
    supplier: 'purchasing.col.supplier',
    received_on: 'purchasing.col.receivedOn',
    method: 'purchasing.col.method',
    reference: 'purchasing.col.reference',
    amount: 'purchasing.col.amount',
    actions: needed('purchasing.col.actions', { words: false }),
  }),
  pagination,
}

import { header, inPlace, list, needed, part, values, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/** /purchasing/returns/:returnId */
export const purchaseReturnParts: PageParts = {
  header: header({
    back: inPlace('purchasing.return.back', { words: false }),
    print: 'purchasing.return.printDebitNote',
    email: 'purchasing.emailSupplier',
  }),
  emailed: part('appDesigns.purchasing.emailed'),
  info: part('products.editor.details', values({
    supplier: 'purchasing.col.supplier',
    store: 'purchasing.return.fromStore',
    date: 'purchasing.col.date',
    receipt: 'purchasing.col.receipt',
    reason: 'purchasing.col.reason',
    notes: 'purchasing.return.notes',
  })),
  lines: list({
    product: needed('purchasing.lines.product'),
    quantity: needed('purchasing.lines.qty'),
    serials: 'purchasing.receipt.serials',
    unit_cost: 'purchasing.lines.unitCost',
    tax: 'purchasing.lines.tax',
    total: needed('purchasing.lines.total'),
  }, { label: 'purchasing.return.goodsReturned' }),
}
export const purchaseReturnLayout: PageLayout = { width: '64rem' }

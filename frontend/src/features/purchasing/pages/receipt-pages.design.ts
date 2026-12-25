import { card, columns, filters, header, inPlace, list, needed, pagination, part, tabs, values, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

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

/** /purchasing/receipts/:receiptId */
export const receiptParts: PageParts = {
  header: header({
    back: inPlace('purchasing.receipt.back', { words: false }),
    status: inPlace('purchasing.receipts.awaiting', { required: true }),
    print: 'purchasing.print',
    print_rejection: 'purchasing.receipt.printRejection',
    put_away: 'purchasing.receipt.putAway',
    discard: needed('purchasing.receipt.discard'),
    inspect: needed('purchasing.receipt.inspect'),
    labels: 'purchasing.printLabels',
    return_goods: needed('purchasing.receipt.returnGoods'),
  }),
  awaiting_note: part('appDesigns.part.note', {
    text: inPlace('purchasing.receipts.awaiting'),
  }),
  info: part('products.editor.details', values({
    supplier: 'purchasing.receipt.supplier',
    invoice: 'purchasing.receipt.invoice',
    due: 'purchasing.receipt.due',
    store: 'purchasing.receipt.store',
  })),
  notices: part('appDesigns.purchasing.messages', {
    // Once, right after the posting: a price above the supplier's catalog.
    warnings: inPlace('purchasing.receipt.postedNotes', { required: true }),
    variance: inPlace('appDesigns.purchasing.priceApproval', { words: false }),
  }, { required: true }),
  payment: part('purchasing.paymentStatus.title', {
    heading: inPlace('appDesigns.field.heading'),
    pay: inPlace('purchasing.paymentStatus.pay'),
    ...values({
      bill: 'purchasing.paymentStatus.bill',
      paid: 'purchasing.paymentStatus.paid',
      open: needed('purchasing.paymentStatus.open'),
    }),
    ...columns({
      applied: 'purchasing.paymentStatus.applied',
      date: 'purchasing.col.date',
      amount: needed('purchasing.col.amount'),
    }),
  }),
  lines: list({
    product: needed('purchasing.lines.product'),
    quantity: needed('purchasing.lines.qty'),
    free_quantity: 'purchasing.lines.freeQty',
    discount: 'purchasing.lines.discountPercent',
    ordered_price: 'purchasing.receipt.orderedPrice',
    variance: 'purchasing.receipt.variance',
    bill_discount: 'purchasing.receipt.billDiscount',
    // Nothing else says that a part of the quantity was not taken into stock.
    rejected: needed('purchasing.receipt.rejected'),
    returned: 'purchasing.receipt.returned',
    serials: 'purchasing.receipt.serials',
    effective_cost: 'purchasing.lines.effectiveCost',
    charges: 'purchasing.receipt.charges',
    landed_unit_cost: 'purchasing.receipt.landedUnitCost',
    later_vouchers: 'purchasing.receipt.laterVouchers',
    unit_cost: 'purchasing.lines.unitCost',
    tax: 'purchasing.lines.tax',
    total: needed('purchasing.lines.total'),
  }, { label: 'purchasing.receipt.goodsReceived' }),
  charges: card('landedCost.receiptCharges.title', {
    ...columns({
      charge: needed('landedCost.charges.charge'),
      billed_by: 'landedCost.editor.billedBy',
      allocation: 'landedCost.charges.allocation',
      amount: needed('landedCost.charges.amount'),
      tax: 'landedCost.charges.tax',
    }),
    ...values({
      goods_total: 'landedCost.receiptCharges.goodsTotal',
      charges_total: 'landedCost.receiptCharges.chargesTotal',
      landed_total: needed('landedCost.receiptCharges.landedTotal'),
      payable: wordless('landedCost.receiptCharges.payableToSupplier'),
    }),
    vouchers: inPlace('landedCost.receiptCharges.laterVouchers'),
  }),
}
export const receiptLayout: PageLayout = { width: '64rem' }

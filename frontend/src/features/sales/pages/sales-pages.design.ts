import { card, filters, header, inPlace, list, needed, pagination, part, row, values, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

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

/** /sales/:saleId */
export const saleParts: PageParts = {
  header: header({
    back: inPlace('sales.detail.back', { words: false }),
    status: inPlace('returns.col.status', { required: true, words: false }),
    exchange: inPlace('sales.exchange'),
    receipt: 'sales.detail.receipt',
    send_receipt: 'sales.detail.sendReceipt',
    return_items: needed('sales.detail.returnItems'),
    cancel: needed('sales.detail.cancelSale'),
  }),
  details: part('products.editor.details', values({
    sold: 'sales.detail.sold',
    customer: 'sales.detail.customer',
    cashier: 'sales.detail.cashier',
    sold_by: 'sales.detail.soldBy',
    store: 'sales.detail.store',
    cancelled: needed('sales.detail.cancelled'),
  }), { required: true }),
  lines: list({
    item: needed('sales.line.item'),
    quantity: needed('sales.line.qty'),
    price: 'sales.line.price',
    discount: 'sales.line.discount',
    tax: 'sales.line.tax',
    unit_cost: 'sales.line.unitCost',
    amount: needed('sales.line.amount'),
  }, { label: 'purchasing.order.items' }),
  payments: card('sales.payments.title'),
  totals: card('sales.totals.title', {
    subtotal: 'sales.totals.subtotal',
    discounts: 'sales.totals.discounts',
    tax: wordless('sales.line.tax'),
    total: needed('sales.totals.total'),
    rounding: 'sales.totals.rounding',
    payable: 'sales.totals.payable',
    paid: 'sales.totals.paid',
    change: 'sales.totals.change',
    due: needed('sales.totals.due'),
    // CT1: of a sale on due.
    pay_by: 'sales.totals.payBy',
    credit_approved_by: 'sales.totals.creditApprovedBy',
    cost: 'sales.totals.cost',
  }, { required: true }),
  offers: card('sales.offers.title', {
    promotions: wordless('sales.offers.promotions'),
    coupon: 'sales.offers.coupon',
    approver: wordless('appDesigns.sales.discountApprover'),
    savings: 'sales.offers.saved',
  }),
  deliveries: card('sales.deliveries.title'),
  exchange: card('sales.exchangeCard.title', {
    text: inPlace('appDesigns.sales.exchangeText', { words: false }),
    value: 'sales.exchangeCard.value',
    applied: 'sales.exchangeCard.applied',
    no_cancel: inPlace('sales.exchangeCard.noCancel'),
  }),
  // Nothing else says that goods came back: the status stays "Completed".
  returns: card('sales.returns.title', {}, { required: true }),
}

export const saleLayout: PageLayout = { width: '64rem', rows: [row('phone', [50, 'payments'], [50, 'totals'])] }

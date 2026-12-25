import { card, fields, filters, header, inPlace, list, needed, pagination, part, row, tabs, values, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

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

/** The form: a new order and a draft. */
const form: PageParts = {
  required_note: part('appDesigns.part.note', {
    text: inPlace('common.requiredNote'),
  }),
  details: card('purchasing.order.card', fields({
    supplier_id: needed('purchasing.order.supplier'),
    store_id: needed('purchasing.order.deliverToStore'),
    order_date: needed('purchasing.order.orderDate'),
    expected_date: 'purchasing.order.expectedDelivery',
    notes: 'purchasing.order.notes',
  }), { required: true }),
  items: card('purchasing.order.items', {
    totals: needed('purchasing.lines.totalsPreview', { words: false, fixed: true }),
    catalog_hints: inPlace('supplyChain.poHints.title'),
  }, { required: true }),
}
const save = {
  save_draft: needed('purchasing.order.saveDraft'),
  save_submit: needed('purchasing.order.saveSubmit'),
}

/** /purchasing/orders/new */
export const newPurchaseOrderParts: PageParts = {
  header: header({
    back: inPlace('purchasing.order.back', { words: false }),
  }),
  ...form,
  actions: part('appDesigns.purchasing.saveButtons', save, { required: true }),
}
export const newPurchaseOrderLayout: PageLayout = { width: '64rem' }

/** /purchasing/orders/:orderId: the form for a draft, any other order is only shown (from `info` on). */
export const purchaseOrderParts: PageParts = {
  header: header({
    back: inPlace('purchasing.order.back', { words: false }),
    status: inPlace('purchasing.col.status', { required: true, words: false }),
    approval_level: inPlace('appDesigns.purchasing.approvalLevel', { words: false }),
    pre_approved: inPlace('purchasing.order.preApproved'),
    cancel_draft: inPlace('purchasing.order.cancelDraft', { required: true }),
    print: 'purchasing.print',
    email: 'purchasing.emailSupplier',
    change_date: 'purchasing.order.changeDate',
    follow_up: 'purchasing.order.addFollowUp',
    remind: 'purchasing.order.emailReminder',
    labels: 'purchasing.printLabels',
    reject: needed('purchasing.order.reject'),
    approve: needed('purchasing.order.approve'),
    cancel: needed('purchasing.order.cancelOrder'),
    close_short: needed('purchasing.order.closeShort'),
    receive: needed('purchasing.order.receiveGoods'),
  }),
  notices: part('appDesigns.purchasing.messages', {
    waiting: inPlace('purchasing.poStatus.pending_approval', { words: false }),
    rejection: inPlace('appDesigns.purchasing.rejection', { required: true, words: false }),
    origin: inPlace('appDesigns.purchasing.origin', { words: false }),
    emailed: inPlace('appDesigns.purchasing.emailed', { words: false }),
    closed: inPlace('purchasing.poStatus.closed', { words: false }),
  }, { required: true }),
  ...form,
  actions: part('appDesigns.purchasing.saveButtons', {
    submits_for: wordless('appDesigns.purchasing.approvalNeeded'),
    ...save,
  }, { required: true }),
  info: part('products.editor.details', values({
    supplier: 'purchasing.order.supplier',
    store: 'purchasing.order.deliverTo',
    dates: 'purchasing.order.orderedExpected',
    notes: 'purchasing.order.notes',
  })),
  lines: list({
    product: needed('purchasing.lines.product'),
    quantity: needed('purchasing.lines.qty'),
    free_quantity: 'purchasing.lines.freeQty',
    discount: 'purchasing.lines.discountPercent',
    received: 'purchasing.order.received',
    unit_cost: 'purchasing.lines.unitCost',
    tax: 'purchasing.lines.tax',
    total: needed('purchasing.lines.total'),
  }, { label: 'appDesigns.purchasing.orderedItems' }),
  history: card('purchasing.order.history'),
  date_changes: card('purchasing.order.dateChanges'),
  follow_ups: card('purchasing.order.followUps'),
}
export const purchaseOrderLayout: PageLayout = { width: '64rem', rows: [row('phone', [50, 'date_changes'], [50, 'follow_ups'])] }

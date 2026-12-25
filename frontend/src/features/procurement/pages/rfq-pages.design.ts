import { card, fields, filters, header, inPlace, list, needed, pagination, part, row, tabs, values, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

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

/** The form: a new RFQ and a draft. */
const request = card('procurement.form.request', fields({
  title: needed('procurement.field.title'),
  store_id: needed('procurement.rfqForm.deliverTo'),
  needed_by: 'procurement.field.neededBy',
  reply_by: needed('procurement.field.replyBy'),
  notes: 'procurement.rfqForm.notesForSuppliers',
}), { required: true })
const addLine = needed('procurement.form.addLine', { fixed: true })
const suppliers = needed('procurement.suppliers.listAria', { words: false, fixed: true })
const actions = part('purchasing.col.actions', {
  save_draft: needed('procurement.form.saveDraft'),
  save_send: needed('procurement.rfqForm.saveSend'),
}, { required: true })

/** /purchasing/rfqs/new */
export const newRfqParts: PageParts = {
  header: header({
    back: inPlace('procurement.rfqs.back', { words: false }),
  }),
  request,
  items: card('procurement.form.items', { add_line: addLine }, { required: true }),
  suppliers: card('procurement.rfqs.suppliers', { suppliers }, { required: true }),
  actions,
}
export const newRfqLayout: PageLayout = { width: '64rem' }

/** /purchasing/rfqs/:rfqId: a draft in the form, else to read, with its quotes. */
export const rfqParts: PageParts = {
  header: header({
    back: inPlace('procurement.rfqs.back', { words: false }),
    status: inPlace('procurement.col.status', { required: true, words: false }),
    cancel: needed('procurement.rfqs.cancel'),
    close: needed('procurement.rfqs.closeWithoutAward'),
    award: needed('procurement.rfqs.award'),
  }),
  source: part('procurement.rfqs.requisition'),
  request,
  items: card('procurement.form.items', {
    lines_note: inPlace('appDesigns.part.note'),
    add_line: addLine,
  }, { required: true }),
  suppliers: card('procurement.rfqs.suppliers', {
    // Its help text speaks of the ticks below it.
    on_rfq_now: inPlace('procurement.rfqForm.onRfqNow', { help: true }),
    remove: inPlace('common.remove', { words: false }),
    suppliers,
  }, { required: true }),
  actions,
  details: part('products.editor.details', values({
    title: 'procurement.field.title',
    store: 'procurement.rfqs.deliverTo',
    dates: 'procurement.rfqs.replyNeeded',
    requisition: 'procurement.rfqs.requisition',
    notes: 'procurement.field.notes',
  })),
  lines: list({
    product: needed('procurement.col.product'),
    quantity: needed('procurement.col.quantity'),
  }, { label: 'procurement.requestedItems' }),
  orders: card('procurement.rfqs.purchaseOrders'),
  invited: part('procurement.rfqs.invitedAria', {
    heading: inPlace('appDesigns.field.heading'),
    invite: needed('procurement.rfqs.invite', { fixed: true }),
    intro: inPlace('appDesigns.field.intro', { words: false }),
    pdf: needed('appDesigns.purchasing.pdf', { words: false }),
    // Screen readers hear them with the supplier's name, in the page's words.
    remove: needed('common.remove', { words: false }),
    record_quote: needed('procurement.rfqs.recordQuote', { words: false }),
    decline: needed('procurement.rfqs.declined', { words: false }),
  }, { required: true }),
  history: card('procurement.requisitions.history'),
  comparison: part('procurement.rfqs.comparison', {
    // Screen readers know the table by it.
    heading: needed('appDesigns.field.heading', { fixed: true }),
  }, { required: true }),
}
export const rfqLayout: PageLayout = { width: '72rem', rows: [row('tablet', [66.67, 'lines', 'orders'], [33.33, 'invited', 'history'])] }

import { card, fields, filters, header, inPlace, list, needed, pagination, part, row, tabs, values, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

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

/** The form: a new requisition and a draft. */
const form = {
  request: card('procurement.form.request', fields({
    store_id: needed('procurement.field.forStore'),
    needed_by: 'procurement.field.neededBy',
    notes: 'procurement.field.notes',
  }), { required: true }),
  items: card('procurement.form.items', {
    add_line: needed('procurement.form.addLine'),
    estimate: 'procurement.estimatedTotal',
    server_note: inPlace('appDesigns.part.note'),
  }, { required: true }),
  actions: part('purchasing.col.actions', {
    save_draft: needed('procurement.form.saveDraft'),
    save_submit: needed('procurement.reqForm.saveSubmit'),
  }, { required: true }),
}

/** /purchasing/requisitions/new */
export const newRequisitionParts: PageParts = {
  header: header({
    back: inPlace('procurement.requisitions.back', { words: false }),
  }),
  ...form,
}
export const newRequisitionLayout: PageLayout = { width: '64rem' }

/** /purchasing/requisitions/:requisitionId: a draft in the form, else to read. */
export const requisitionParts: PageParts = {
  header: header({
    back: inPlace('procurement.requisitions.back', { words: false }),
    status: inPlace('procurement.col.status', { required: true, words: false }),
    approval_level: inPlace('appDesigns.purchasing.approvalLevel', { words: false }),
    cancel: needed('procurement.requisitions.cancel'),
    submit: needed('procurement.requisitions.submitForApproval'),
    reject: needed('procurement.approvals.reject'),
    approve: needed('procurement.approvals.approve'),
    convert: needed('procurement.convert.submit'),
  }),
  note: part('appDesigns.part.note', {
    own_note: inPlace('procurement.requisitions.ownNote'),
    rejection: inPlace('appDesigns.purchasing.rejection', { required: true, words: false }),
  }, { required: true }),
  ...form,
  details: part('products.editor.details', values({
    store: 'procurement.field.forStore',
    requested_by: 'procurement.field.requestedBy',
    needed_by: 'procurement.field.neededBy',
    estimated_total: needed('procurement.requisitions.totalInclTax'),
    approved_by: 'procurement.requisitions.approvedBy',
    notes: 'procurement.field.notes',
  }), { required: true }),
  lines: list({
    product: needed('procurement.col.product'),
    quantity: needed('procurement.col.qty'),
    estimated_unit_cost: 'procurement.requisitions.col.estCost',
    supplier: 'procurement.col.supplier',
    // The estimated total stands below it.
    converted: needed('procurement.requisitions.col.converted'),
  }, { label: 'procurement.requestedItems' }),
  converted: card('procurement.requisitions.convertedTo'),
  history: card('procurement.requisitions.history'),
  created: part('procurement.history.draft'),
}
export const requisitionLayout: PageLayout = { width: '64rem', rows: [row('tablet', [66.67, 'details', 'lines'], [33.33, 'converted', 'history'])] }

import { card, columns, filters, header, inPlace, list, needed, pagination, part, tabs, values, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/** /suppliers/:supplierId */
export const supplierParts: PageParts = {
  header: header({
    back: inPlace('supplyChain.supplier.back', { words: false }),
    code: inPlace('suppliers.col.code', { words: false }),
    status: inPlace('supplyChain.col.status', { required: true, words: false }),
    statement: 'supplyChain.supplier.statement',
    new_order: 'supplyChain.supplier.newOrder',
    edit: 'supplyChain.supplier.edit',
  }),
  contact: part('supplyChain.supplier.contact', {
    contact_person: wordless('supplyChain.supplier.contactPerson'),
    phone: wordless('supplyChain.supplier.phone'),
    email: wordless('supplyChain.supplier.email'),
    payment_terms: 'supplyChain.supplier.paymentTerms',
    balance: inPlace('supplyChain.supplier.balanceOwed'),
  }),
  tabs: tabs({
    catalog: needed('supplyChain.supplier.tab.catalog'),
    // A credit is applied to bills, and taken back from them, nowhere else.
    bills: needed('supplyChain.supplier.tab.bills'),
    performance: 'supplyChain.supplier.tab.performance',
    details: 'supplyChain.supplier.tab.details',
  }, { required: true }),
  catalog_filters: filters({
    search: inPlace('appDesigns.field.search'),
    export: wordless('appDesigns.field.export'),
    create: 'supplyChain.catalog.addProduct',
  }, { gap: 0 }),
  catalog: list({
    product: needed('supplyChain.col.product'),
    supplier_sku: 'supplyChain.catalog.col.supplierSku',
    unit_cost: 'supplyChain.col.unitCost',
    pack: 'supplyChain.col.pack',
    min_order: 'supplyChain.col.minOrder',
    lead_time: 'supplyChain.col.leadTime',
    last_cost: 'supplyChain.col.lastCost',
    change_90: 'supplyChain.col.change90',
    status: 'supplyChain.col.status',
    actions: needed('supplyChain.col.actions', { words: false }),
  }, { label: 'supplyChain.supplier.tab.catalog', gap: 0 }),
  pagination,
  bills_summary: part('appDesigns.part.summary', {
    open_total: inPlace('supplyChain.bills.openBills'),
    advance: inPlace('supplyChain.bills.advance'),
    all_bills: 'supplyChain.bills.allBills',
    apply_credit: 'supplyChain.bills.applyCredit',
    record_payment: 'supplyChain.bills.recordPayment',
  }, { gap: 0 }),
  open_bills: card('supplyChain.bills.openBills', columns({
    bill: needed('supplyChain.bills.col.bill'),
    date: 'supplyChain.bills.col.date',
    // Overdue bills are marked here only.
    due: needed('supplyChain.bills.col.due'),
    open: 'supplyChain.bills.col.open',
    status: 'supplyChain.col.status',
  }), { required: true, gap: 0 }),
  credits: card('supplyChain.bills.creditTitle', columns({
    // Screen readers hear it with the credit, in the page's words.
    apply: inPlace('supplyChain.bills.apply', { required: true, words: false }),
    credit: needed('supplyChain.bills.col.credit'),
    bill: 'supplyChain.bills.col.bill',
    applied_on: 'supplyChain.bills.col.appliedOn',
    amount: 'supplyChain.bills.col.amount',
    actions: needed('supplyChain.col.actions', { words: false }),
  }), { required: true }),
  // The period and branch of the figures (PerformanceFilters, shared with /purchasing/supplier-performance).
  performance: part('supplyChain.supplier.tab.performance', {
    from: 'supplierPerformance.filter.from',
    to: 'supplierPerformance.filter.to',
    branch: 'supplierPerformance.filter.branch',
  }, { required: true }),
  details: part('supplyChain.supplier.tab.details', values({
    contact_person: 'supplyChain.supplier.contactPerson',
    phone: 'supplyChain.supplier.phone',
    email: 'supplyChain.supplier.email',
    tax_number: 'supplyChain.supplier.bin',
    payment_terms_days: 'supplyChain.supplier.paymentTerms',
    opening_balance: 'supplyChain.supplier.openingBalance',
    address: 'supplyChain.supplier.address',
    notes: 'supplyChain.supplier.notes',
  }), { required: true }),
}
export const supplierLayout: PageLayout = { width: '72rem' }

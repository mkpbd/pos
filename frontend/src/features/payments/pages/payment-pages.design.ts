import { filters, header, list, needed, pagination, part, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /payments */
export const paymentsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
  }),
  tabs: tabs(),
  filters: filters({
    dates: wordless('appDesigns.field.dates'),
    direction: wordless('payments.filter.direction'),
    method: wordless('payments.filter.method'),
    wallet: wordless('payments.filter.wallet'),
    type: wordless('payments.filter.type'),
    search: 'appDesigns.field.search',
  }),
  summary: part('appDesigns.part.summary', {
    in: 'payments.total.in',
    out: 'payments.total.out',
    net: 'payments.total.net',
  }),
  table: list({
    date: needed('payments.col.date'),
    entry: needed('payments.col.entry'),
    method: 'payments.col.method',
    session: 'payments.col.session',
    by: 'payments.col.by',
    amount: 'payments.col.amount',
  }),
  pagination,
}

/** /payments/customers */
export const customerPaymentsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
  }),
  tabs: tabs(),
  filters: filters({
    search: 'appDesigns.field.search',
  }),
  table: list({
    receipt: needed('payments.col.receipt'),
    date: 'payments.col.date',
    customer: 'payments.col.customer',
    method: 'payments.col.method',
    by: 'payments.col.by',
    amount: 'payments.col.amount',
    actions: needed('payments.col.actions', { words: false }),
  }),
  pagination,
}

import { card, filters, header, inPlace, list, needed, pagination, part, row, values, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/** /cod-remittances */
export const codRemittancesParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    create: 'cod.list.new',
  }),
  outstanding: part('cod.outstanding.title'),
  filters: filters({
    search: 'appDesigns.field.search',
    courier: wordless('webOrders.filter.courier'),
    dates: wordless('webOrders.list.dates'),
    sort: wordless('webOrders.list.sort'),
    from: 'cod.list.receivedFrom',
    to: 'webOrders.filter.to',
    clear: 'webOrders.filter.clear',
  }),
  summary: part('appDesigns.part.summary', {
    count: 'cod.list.count',
    gross: 'cod.col.gross',
    fee: 'cod.col.fee',
    net: 'cod.col.net',
  }),
  table: list({
    remittance: needed('cod.col.remittance'),
    courier: 'webOrders.detail.courier',
    reference: 'cod.col.reference',
    received: 'cod.col.received',
    gross: 'cod.col.gross',
    fee: 'cod.col.fee',
    net: 'cod.col.net',
  }),
  pagination,
}

/** /cod-remittances/:remittanceId */
export const codRemittanceParts: PageParts = {
  header: header({
    back: inPlace('cod.back', { words: false }),
    recorded: inPlace('cod.detail.recorded'),
    print: 'cod.print.button',
    csv: 'cod.detail.csv',
  }),
  details: card('cod.col.remittance', values({
    courier: 'webOrders.detail.courier',
    statement_no: 'cod.detail.statementNo',
    received: 'cod.col.received',
    recorded: 'cod.detail.recorded',
    note: 'cod.detail.note',
    fee_expense: 'cod.detail.feeExpense',
  })),
  amounts: card('cod.detail.amounts', {
    gross: 'cod.amounts.gross',
    fee: 'cod.amounts.fee',
    net: needed('cod.amounts.net'),
    note: inPlace('appDesigns.part.note'),
  }, { required: true }),
  orders: list({
    order: needed('webOrders.col.order'),
    tracking: 'cod.detail.tracking',
    customer: 'webOrders.col.customer',
    delivered: 'webOrders.status.delivered',
    amount: needed('webOrders.col.amount'),
  }, { label: 'cod.detail.orders' }),
}

export const codRemittanceLayout: PageLayout = { width: '64rem', rows: [row('phone', [50, 'details'], [50, 'amounts'])] }

import { filters, header, list, needed, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /accounting */
export const chartOfAccountsParts: PageParts = {
  header: header({
    transfer: 'accounting.transfer.title',
    create: 'accounting.account.new',
  }),
  tabs: tabs(),
  filters: filters({
    as_of: 'accounting.chart.asOf',
    branch: wordless('accounting.chart.branch'),
    reports: wordless('appDesigns.accounting.reports'),
  }),
  table: list({
    code: needed('accounting.account.code'),
    account: needed('accounting.col.account'),
    type: 'accounting.account.type',
    balance: 'accounting.col.balance',
    actions: needed('accounting.col.actions', { words: false }),
  }),
}

import { filters, header, list, needed, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /accounting/ledger. The account is what the page shows, so its choice stays, and the block it stands in. */
export const ledgerParts: PageParts = {
  header: header({
    transfer: 'accounting.transfer.title',
    export: wordless('appDesigns.field.export'),
  }),
  tabs: tabs(),
  filters: filters({
    account: needed('accounting.ledger.account', { words: false }),
    from: 'accounting.from',
    to: 'accounting.to',
    branch: wordless('accounting.ledger.branch'),
  }, { required: true }),
  table: list({
    date: needed('accounting.col.date'),
    journal: 'accounting.col.journal',
    details: 'accounting.col.details',
    debit: 'accounting.col.debit',
    credit: 'accounting.col.credit',
    balance: 'accounting.col.balance',
    reconciled: 'accounting.ledger.reconciled',
  }),
}

import { columns, fields, header, inPlace, locked, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /accounting/opening-balances: it posts to the ledger, so nothing can be left out. */
export const openingBalancesParts: PageParts = {
  header: header(),
  tabs: tabs(),
  in_force: locked('appDesigns.accounting.inForce', {
    text: inPlace('appDesigns.accounting.inForceText', { words: false }),
  }),
  details: locked('accounting.col.details', fields({
    date: 'accounting.opening.asOf',
    branch_id: 'accounting.branch',
  }), { gap: 0 }),
  // It also says that the balances load, or that they could not.
  lines: locked('accounting.opening.table', columns({
    account: 'accounting.col.account',
    type: 'accounting.account.type',
    debit: 'accounting.col.debit',
    credit: 'accounting.col.credit',
  }), { gap: 0 }),
  balance: locked('accounting.opening.preview', {
    debits: 'accounting.balance.debits',
    credits: 'accounting.balance.credits',
    balancing: wordless('appDesigns.accounting.balancing'),
    rule: inPlace('appDesigns.accounting.amountRule'),
  }, { gap: 0 }),
  actions: locked('appDesigns.part.windowButtons', {
    post: inPlace('accounting.opening.post'),
  }, { gap: 0 }),
}

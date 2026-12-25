import { header, list, needed, part, tabs, type PageParts } from '@/features/app-designs/parts'

/** /accounting/reconciliations */
export const reconciliationsParts: PageParts = {
  header: header(),
  tabs: tabs(),
  table: list({
    account: needed('accounting.col.account'),
    last: 'accounting.reconcile.last',
    statement_balance: 'accounting.reconcile.statementBalance',
    draft: 'accounting.reconcile.draft',
  }),
  start: part('accounting.reconcile.start', {}, { gap: 0 }),
}

import { columns, header, inPlace, list, locked, needed, part, tabs, values, wordless, type PageParts } from '@/features/app-designs/parts'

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

/** /accounting/reconciliations/:reconciliationId: it settles the books against the bank, so nothing can be left out. */
export const reconciliationParts: PageParts = {
  header: header({
    delete_draft: needed('accounting.reconcile.deleteDraft'),
    save: needed('appDesigns.field.submit'),
    finish: needed('accounting.reconcile.finish'),
    undo: needed('accounting.reconcile.undo'),
  }),
  tabs: tabs(),
  back: locked('accounting.reconcile.all', {
    link: inPlace('accounting.reconcile.all'),
  }),
  status: locked('appDesigns.accounting.reconcileState', {
    state: wordless('appDesigns.accounting.draftOrFinished'),
    finished_by: wordless('appDesigns.accounting.finishedBy'),
    finish_blocked: wordless('appDesigns.accounting.finishBlocked'),
  }),
  figures: locked('accounting.reconcile.figures', values({
    opening: 'accounting.reconcile.opening',
    cleared: 'accounting.reconcile.cleared',
    // Its label says the date.
    statement: wordless('accounting.reconcile.statementBalance'),
    difference: 'accounting.reconcile.difference',
  })),
  statement: locked('appDesigns.accounting.statement', {
    statement_date: 'accounting.reconcile.statementDate',
    statement_balance: 'accounting.reconcile.statementBalance',
    update: 'accounting.reconcile.updateStatement',
  }),
  ticking: locked('appDesigns.accounting.ticking', {
    show: wordless('accounting.reconcile.showLines'),
    tick_all: 'accounting.reconcile.tickAll',
    tick_none: 'accounting.reconcile.tickNone',
    unsaved: 'accounting.reconcile.unsaved',
  }),
  // It also says that the reconciliation loads, that it could not, or that there is nothing to tick.
  lines: locked('accounting.reconcile.lines', columns({
    ticked: wordless('accounting.reconcile.ticked'),
    date: 'accounting.col.date',
    journal: 'accounting.col.journal',
    details: 'accounting.col.details',
    money_in: 'accounting.reconcile.moneyIn',
    money_out: 'accounting.reconcile.moneyOut',
  }), { gap: 0 }),
}

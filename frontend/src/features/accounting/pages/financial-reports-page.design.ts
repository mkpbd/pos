import { filters, header, needed, part, tabs, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/**
 * /accounting/statements. The sheet is the document that goes to paper: it stays as it is. A
 * statement's name is also the title of its sheet and of its export, so a design has no words for it.
 * The first statement is the one the page opens with. The dates of a comparison of one's own are asked
 * for before the statement runs.
 */
export const statementsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    print: 'accounting.statement.print',
  }),
  tabs: tabs(),
  statements: part('accounting.statement.list', {
    financial_position: needed('accounting.statement.kind.financial_position', { words: false }),
    profit_and_loss: wordless('accounting.statement.kind.profit_and_loss'),
    cash_flow: wordless('accounting.statement.kind.cash_flow'),
    trial_balance: wordless('accounting.statement.kind.trial_balance'),
    general_ledger: wordless('accounting.statement.kind.general_ledger'),
    day_book: wordless('accounting.statement.kind.day_book'),
  }, { gap: 0 }),
  filters: filters({
    as_of: 'accounting.statement.asOfLabel',
    from: 'accounting.from',
    to: 'accounting.to',
    compare: 'accounting.statement.compare',
    compare_as_of: needed('accounting.statement.compareAsOf'),
    compare_from: needed('accounting.statement.compareFrom'),
    compare_to: needed('accounting.statement.compareTo'),
    account: wordless('accounting.ledger.account'),
    branch: wordless('accounting.branch'),
  }, { required: true, gap: 0 }),
  view: part('accounting.statement.view', {
    level: wordless('appDesigns.accounting.detail'),
    hide_zero: 'accounting.statement.hideZero',
  }, { gap: 0 }),
  sheet: part('appDesigns.accounting.sheet', {}, { required: true, gap: 0 }),
}

/**
 * The list of statements stands beside the rest from a laptop up, as on the page. There it is 14rem
 * wide; a design's columns are parts of the row, so the list gets what holds those 14rem at each size.
 */
export const statementsLayout: PageLayout = {
  rows: [{
    columns: [
      { width: { base: 25, laptop: 33, tablet: 100 }, parts: ['statements'] },
      { width: { base: 75, laptop: 67, tablet: 100 }, parts: ['filters', 'view', 'sheet'] },
    ],
  }],
}

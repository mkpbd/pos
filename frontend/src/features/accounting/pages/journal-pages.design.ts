import { columns, fields, filters, header, inPlace, list, locked, needed, pagination, part, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /accounting/journals */
export const journalsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    create: 'accounting.journals.new',
  }),
  tabs: tabs(),
  filters: filters({
    from: 'accounting.from',
    to: 'accounting.to',
    source: wordless('accounting.journals.filterSource'),
    account: wordless('accounting.journals.filterAccount'),
    branch: wordless('accounting.journals.filterBranch'),
    search: 'appDesigns.field.search',
  }),
  table: list({
    number: needed('accounting.col.number'),
    date: 'accounting.col.date',
    memo: 'accounting.memo',
    source: 'accounting.col.source',
    kind: 'accounting.col.kind',
    amount: 'accounting.col.amount',
  }),
  pagination,
}

/** /accounting/journals/new: it posts to the ledger, so nothing can be left out. */
export const newJournalParts: PageParts = {
  header: header(),
  tabs: tabs(),
  required_note: locked('appDesigns.part.note', {
    text: inPlace('common.requiredNote'),
  }, { gap: 0 }),
  details: locked('accounting.col.details', fields({
    date: 'accounting.col.date',
    branch_id: 'accounting.branch',
    memo: 'accounting.memo',
  }), { gap: 0 }),
  lines: locked('accounting.journal.lines', {
    ...columns({
      account: 'accounting.col.account',
      debit: 'accounting.col.debit',
      credit: 'accounting.col.credit',
      description: 'accounting.col.description',
      remove: wordless('accounting.journal.remove'),
    }),
    add_line: inPlace('accounting.journal.addLine'),
  }, { gap: 0 }),
  balance: locked('accounting.balance.label', {
    debits: 'accounting.balance.debits',
    credits: 'accounting.balance.credits',
    state: wordless('appDesigns.accounting.balanceState'),
    rule: inPlace('appDesigns.accounting.amountRule'),
  }, { gap: 0 }),
  actions: locked('appDesigns.part.windowButtons', {
    post: 'accounting.journal.post',
    cancel: 'appDesigns.field.cancel',
    memo_needed: 'appDesigns.accounting.memoNeeded',
  }, { gap: 0 }),
}

/** /accounting/journals/:journalId */
export const journalParts: PageParts = {
  header: header({
    reverse: needed('accounting.journal.reverse'),
  }),
  tabs: tabs(),
  back: part('accounting.journals.all', {
    link: inPlace('accounting.journals.all'),
  }),
  details: part('accounting.col.journal', {
    number: inPlace('accounting.col.number', { required: true, words: false }),
    date: 'accounting.col.date',
    document_date: 'accounting.journal.documentDate',
    memo: 'accounting.memo',
    branch: 'accounting.branch',
    source: 'accounting.col.source',
    reverses: 'accounting.journal.reverses',
    reversed_by: needed('accounting.journal.reversedBy'),
    recorded_by: 'accounting.journal.recordedBy',
  }, { required: true }),
  lines: list({
    account: needed('accounting.col.account'),
    description: 'accounting.col.description',
    debit: needed('accounting.col.debit'),
    credit: needed('accounting.col.credit'),
  }, { label: 'accounting.journal.lines' }),
}

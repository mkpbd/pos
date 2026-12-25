import { filters, header, inPlace, list, needed, pagination, part, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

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

import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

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

import { filters, header, inPlace, list, needed, pagination, part, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /expenses */
export const expensesParts: PageParts = {
  header: header(),
  tabs: tabs({
    expense: needed('expenses.tab.expense'),
    income: 'expenses.tab.income',
    categories: 'expenses.tab.categories',
  }),
  filters: filters({
    from: 'expenses.filter.from',
    to: 'expenses.filter.to',
    category: wordless('expenses.filter.category'),
    search: 'appDesigns.field.search',
    voided: 'expenses.filter.voided',
    export: inPlace('appDesigns.field.export', { words: false }),
    create: inPlace('appDesigns.field.create', { words: false }),
  }, { gap: 0 }),
  summary: part('appDesigns.part.summary', {
    total: wordless('appDesigns.field.total'),
    by_category: wordless('expenses.byCategory'),
  }, { gap: 0 }),
  table: list({
    number: needed('expenses.col.number'),
    date: 'expenses.col.date',
    category: 'expenses.col.category',
    party: wordless('appDesigns.expenses.party'),
    method: 'expenses.col.method',
    amount: 'expenses.col.amount',
    actions: needed('expenses.col.actions', { words: false }),
  }, { gap: 0 }),
  pagination,
  categories: list({
    create: inPlace('expenses.categories.new'),
    category: needed('expenses.categories.col.category'),
    type: 'expenses.categories.col.type',
    status: 'expenses.categories.col.status',
    actions: needed('expenses.col.actions', { words: false }),
  }, { label: 'expenses.tab.categories', gap: 0 }),
}

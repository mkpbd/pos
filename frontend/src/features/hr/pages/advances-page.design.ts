import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /hr/advances */
export const advancesParts: PageParts = {
  header: header({
    create: 'hr.advance.give',
  }),
  tabs: tabs(),
  filters: filters({
    status: wordless('hr.filter.status'),
  }),
  table: list({
    number: needed('hr.advance.number'),
    employee: needed('hr.col.employee'),
    given_on: 'hr.advance.givenOn',
    amount: 'hr.advance.amount',
    installment: 'hr.advance.installment',
    remaining: 'hr.advance.remaining',
    status: 'hr.col.status',
  }),
  pagination,
}

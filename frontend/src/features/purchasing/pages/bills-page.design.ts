import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /purchasing/bills */
export const billsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
  }),
  tabs: tabs(),
  filters: filters({
    view: wordless('purchasing.bills.which'),
    supplier: wordless('purchasing.col.supplier'),
    branch: wordless('purchasing.branch'),
  }),
  table: list({
    select: wordless('purchasing.bills.select'),
    supplier: 'purchasing.col.supplier',
    bill: needed('purchasing.bills.bill'),
    date: 'purchasing.col.date',
    due_date: 'purchasing.bills.dueDate',
    days_overdue: 'purchasing.bills.daysOverdue',
    amount: 'purchasing.col.amount',
    paid: 'purchasing.bills.paid',
    open: 'purchasing.bills.open',
    status: 'purchasing.col.status',
  }),
  pagination,
}

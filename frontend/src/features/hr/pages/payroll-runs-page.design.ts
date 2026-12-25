import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /hr/payroll */
export const payrollRunsParts: PageParts = {
  header: header({
    create: 'hr.payroll.new',
  }),
  tabs: tabs(),
  filters: filters({
    branch: wordless('hr.filter.branch'),
    period: wordless('hr.payroll.filter.period'),
    kind: wordless('hr.payroll.filter.kind'),
    status: wordless('hr.filter.status'),
  }),
  table: list({
    run: needed('hr.payroll.run'),
    period: 'hr.payroll.period',
    branch: 'hr.col.branch',
    employees: 'hr.payroll.employees',
    net: 'hr.payroll.net',
    paid: 'hr.payroll.paid',
    status: 'hr.col.status',
  }),
  pagination,
}

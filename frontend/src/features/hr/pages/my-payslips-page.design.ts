import { header, list, needed, tabs, type PageParts } from '@/features/app-designs/parts'

/** /hr/payslips */
export const myPayslipsParts: PageParts = {
  header: header(),
  tabs: tabs(),
  table: list({
    period: needed('hr.payroll.period'),
    net: 'hr.payroll.net',
    paid: 'hr.payroll.paid',
    status: 'hr.col.status',
    actions: needed('hr.actions', { words: false }),
  }),
}

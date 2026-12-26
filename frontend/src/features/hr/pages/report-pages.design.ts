import { filters, header, list, needed, tabs, type PageParts } from '@/features/app-designs/parts'

/** /hr/attendance/summary: what each employee's month adds up to (./attendance-summary-page.tsx). */
export const attendanceSummaryParts: PageParts = {
  header: header({ export: 'hr.summary.download' }),
  tabs: tabs(),
  filters: filters({ branch: 'hr.field.branch', month: 'hr.summary.month' }),
  table: list({
    employee: needed('hr.col.employee'),
    present: 'hr.summary.present',
    late: 'hr.summary.late',
    half_day: 'hr.summary.halfDay',
    absent: 'hr.summary.absent',
    leave_paid: 'hr.summary.paidLeave',
    leave_unpaid: 'hr.summary.unpaidLeave',
    holidays: 'hr.summary.holidays',
    weekly_off: 'hr.summary.weeklyOff',
    unmarked: 'hr.summary.unmarked',
    worked_hours: 'hr.summary.workedHours',
    overtime_hours: 'hr.summary.overtimeHours',
    late_minutes: 'hr.summary.lateMinutes',
    early_leave: 'hr.summary.earlyLeave',
  }),
}

/** /hr/attendance/late: who came late, left early or was absent (./late-absence-page.tsx). The days of one employee open inside the table and are not columns of it. */
export const lateAbsenceParts: PageParts = {
  header: header(),
  tabs: tabs(),
  filters: filters({ branch: 'hr.field.branch', month: 'hr.lateReport.month' }),
  table: list({
    employee: needed('hr.col.employee'),
    late: 'hr.lateReport.late',
    late_minutes: 'hr.lateReport.lateMinutes',
    early_leave: 'hr.lateReport.earlyLeave',
    early_minutes: 'hr.lateReport.earlyMinutes',
    half_day: 'hr.lateReport.halfDay',
    absent: 'hr.lateReport.absent',
    unmarked: 'hr.lateReport.unmarked',
  }),
}

/** /hr/commission: what each employee sold in the month and the commission it earns (./commission-page.tsx). */
export const commissionParts: PageParts = {
  header: header(),
  tabs: tabs(),
  filters: filters({ branch: 'hr.field.branch', month: 'hr.commission.month' }),
  table: list({
    employee: needed('hr.col.employee'),
    percent: 'hr.commission.percent',
    sale_count: 'hr.commission.saleCount',
    sales: 'hr.commission.sales',
    returns: 'hr.commission.returns',
    net: 'hr.commission.net',
    commission: 'hr.commission.commission',
  }),
}

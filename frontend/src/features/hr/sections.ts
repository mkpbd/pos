import type { SectionTab } from '@/features/inventory/sections'

/** HR1: every tab names its permission (staff who only request leave see My leave) except, HR2, My payslips (anyone's own). Mirrors the routes. */
export const HR_PERMISSIONS = ['hr.view', 'hr.manage', 'attendance.view', 'leave.request', 'leave.approve', 'payroll.view']

export const HR_TABS: SectionTab[] = [
  { to: '/hr/employees', label: 'nav.tab.hr.employees', permission: 'hr.view' },
  { to: '/hr/attendance', label: 'nav.tab.hr.attendance', permission: 'attendance.view' },
  { to: '/hr/attendance/summary', label: 'nav.tab.hr.summary', permission: 'attendance.view' },
  { to: '/hr/leave', label: 'nav.tab.hr.leave', permission: 'leave.request' },
  { to: '/hr/leave/requests', label: 'nav.tab.hr.requests', permission: ['leave.approve', 'hr.view'] },
  { to: '/hr/holidays', label: 'nav.tab.hr.holidays', permission: 'hr.view' },
  // HR2: payroll runs and advances (payroll.view: Branch Managers see neither); own payslips for every linked staff member
  // (AC0: no permission — the API needs only a linked employee).
  { to: '/hr/payroll', label: 'nav.tab.hr.payroll', permission: 'payroll.view' },
  { to: '/hr/advances', label: 'nav.tab.hr.advances', permission: 'payroll.view' },
  { to: '/hr/payslips', label: 'nav.tab.hr.payslips' },
  { to: '/hr/settings', label: 'nav.tab.settings', permission: 'hr.manage' },
]

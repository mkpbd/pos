import type { CurrentUser } from '@/features/auth/types'
import { makeCurrentUser } from '@/test/fixtures'
import { ok } from '@/test/utils'

/** HR1 test data shaped like the backend presenters (EmployeeController, AttendanceSheet, LeaveRequestController …). */

export const HR_MANAGER_PERMISSIONS = ['branches.view', 'users.view', 'hr.view', 'hr.manage', 'attendance.view', 'attendance.manage', 'leave.request', 'leave.approve']

export const hrManager = (locale?: string): CurrentUser => {
  const me = makeCurrentUser({ roles: [{ id: 'r-2', name: 'Branch Manager', system_key: 'branch_manager' }], permissions: HR_MANAGER_PERMISSIONS })
  return locale ? { ...me, user: { ...me.user, locale } } : me
}

/** A cashier: only requests their own leave (and clocks in). */
export const staffMember = (locale?: string): CurrentUser => {
  const me = makeCurrentUser({
    user: { id: 'u-4', name: 'Pos Cashier', email: 'pos@corner.test', phone: null, is_platform_admin: false, last_login_at: null },
    roles: [{ id: 'r-3', name: 'Cashier', system_key: 'cashier' }],
    permissions: ['branches.view', 'leave.request'],
    branches: [{ id: 'b-1', code: 'MAIN', name: 'Main Branch', is_active: true }],
  })
  return locale ? { ...me, user: { ...me.user, locale } } : me
}

export const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })

export const employeeRow = {
  id: 'e-1', code: 'EMP-000001', name: 'Karim Mia', name_bn: 'করিম মিয়া',
  branch: { id: 'b-1', name: 'Main Branch' }, department: { id: 'd-1', name: 'Sales' }, designation: { id: 'g-1', name: 'Salesman' },
  user: { id: 'u-4', name: 'Pos Cashier' }, phone: '01711000001', email: null, employment_type: 'permanent', joined_on: '2026-01-10',
  status: 'active', payment_method: 'mobile', nid: '••••6789', bank_account: null, mobile_wallet: '017••••0001',
}

export const employeeDetail = (overrides: Record<string, unknown> = {}) => ({
  ...employeeRow,
  numbers_masked: true, date_of_birth: '1995-05-05', gender: 'male', address: 'Mirpur, Dhaka',
  emergency_contact: { name: 'Rahima', phone: '01811000002' }, confirmed_on: null, left_on: null, leaving_reason: null,
  bank_name: null, notes: null, created_at: '2026-01-10T04:00:00Z',
  ...overrides,
})

/** HR3b: the usual hours (no roster entry). */
export const usualDuty = { kind: 'usual', shift: null, starts_at: '09:00', ends_at: '17:00', work_minutes: 480 }

const sheetRow = (id: string, code: string, name: string, extra: Record<string, unknown> = {}) => ({
  employee: { id, code, name, name_bn: null, designation: 'Salesman', linked: true },
  marked: false, status: null, default_status: null, duty: usualDuty, clock_in_at: null, clock_out_at: null, worked_minutes: null,
  late_minutes: 0, early_minutes: 0, suggested_overtime_minutes: 0, overtime_minutes: 0, source: null, note: null, corrected_at: null, leave_request_id: null,
  ...extra,
})

export const sheet = (date: string) => ({
  branch_id: 'b-1', date, day: null, holiday: null,
  rows: [
    sheetRow('e-1', 'EMP-000001', 'Karim Mia', { marked: true, status: 'present', clock_in_at: `${date}T03:00:00Z`, clock_out_at: `${date}T13:00:00Z`, worked_minutes: 600, suggested_overtime_minutes: 120, source: 'clock' }),
    sheetRow('e-2', 'EMP-000002', 'Jamal Uddin'),
    sheetRow('e-3', 'EMP-000003', 'Salma Begum', { status: 'leave', default_status: 'leave', leave_request_id: 'lr-1' }),
    sheetRow('e-4', 'EMP-000004', 'Rina Akter'),
  ],
})

export const leaveTypes = [
  { id: 'lt-1', name: 'Casual leave', code: 'CL', paid: true, days_per_year: '10.0', accrual: 'fixed', carry_forward_max: null, requires_document: false, is_active: true },
  { id: 'lt-2', name: 'Unpaid leave', code: 'UL', paid: false, days_per_year: null, accrual: 'fixed', carry_forward_max: null, requires_document: false, is_active: true },
]

export const balances = {
  employee_id: 'e-1', year: 2026,
  balances: [
    { leave_type: { id: 'lt-1', name: 'Casual leave', code: 'CL', paid: true }, limited: true, entitled: '10.0', carried_forward: '0.0', taken: '8.0', pending: '0.0', remaining: '2.0' },
    { leave_type: { id: 'lt-2', name: 'Unpaid leave', code: 'UL', paid: false }, limited: false, entitled: null, carried_forward: null, taken: '0.0', pending: '0.0', remaining: null },
  ],
}

export const leaveRequest = (overrides: Record<string, unknown> = {}) => ({
  id: 'lr-9', employee: { id: 'e-2', code: 'EMP-000002', name: 'Jamal Uddin', branch_id: 'b-1' },
  leave_type: { id: 'lt-1', name: 'Casual leave', code: 'CL', paid: true }, starts_on: '2026-12-06', ends_on: '2026-12-07', half_day: false, days: '2.0',
  reason: 'Family wedding', status: 'pending', requested_by: { id: 'u-7', name: 'Jamal' }, decided_by: null, decided_at: null, decision_note: null,
  created_at: '2026-12-01T04:00:00Z',
  ...overrides,
})

export const myClock = (today: Record<string, unknown> | null = null) => ({
  employee: { id: 'e-1', code: 'EMP-000001', name: 'Karim Mia', branch_id: 'b-1', status: 'active' },
  date: '2026-12-01',
  duty: usualDuty,
  today,
})

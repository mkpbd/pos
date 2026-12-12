import type { CurrentUser } from '@/features/auth/types'
import { makeCurrentUser } from '@/test/fixtures'
import { HR_MANAGER_PERMISSIONS } from './test-data'

/** HR2 test data shaped like the payroll contract (hr2-spec §2–§6). */

export const PAYROLL_PERMISSIONS = ['payroll.view', 'payroll.manage', 'payroll.approve', 'payroll.pay']

/** An organization admin for HR and payroll. */
export const payrollAdmin = (locale?: string, permissions: string[] = [...HR_MANAGER_PERMISSIONS, ...PAYROLL_PERMISSIONS]): CurrentUser => {
  const me = makeCurrentUser({ permissions })
  return locale ? { ...me, user: { ...me.user, locale } } : me
}

/** The built-in Accountant: sees salaries and pays them, no HR records. */
export const accountant = (): CurrentUser =>
  makeCurrentUser({ roles: [{ id: 'r-5', name: 'Accountant', system_key: 'accountant' }], permissions: ['branches.view', 'payroll.view', 'payroll.pay'] })

export const structure = (overrides: Record<string, unknown> = {}) => ({
  id: 's-2', effective_from: '2026-07-01', basic: '15000.00', house_rent: '7500.00', medical: '1500.00', conveyance: '1000.00', other_allowance: '0.00',
  gross: '25000.00', tds_monthly: '0.00', pf_enabled: true, notes: 'Yearly increment', created_by: { id: 'u-1', name: 'Rahim Uddin' }, created_at: '2026-07-01T04:00:00Z',
  ...overrides,
})

export const salary = {
  employee_id: 'e-1',
  locked_through: '2026-10-31',
  current: structure(),
  history: [structure(), structure({ id: 's-1', effective_from: '2026-01-10', basic: '12000.00', house_rent: '6000.00', gross: '20500.00', notes: null })],
}

export const line = (overrides: Record<string, unknown> = {}) => ({
  id: 'l-1', employee: { id: 'e-1', code: 'EMP-000001', name: 'Karim Mia', designation: 'Salesman' }, payment_method: 'mobile', bank_name: null, account_masked: '017••••0001',
  structure: { basic: '15000.00', house_rent: '7500.00', medical: '1500.00', conveyance: '1000.00', other_allowance: '0.00', gross: '25000.00', tds_monthly: '0.00', pf_enabled: true },
  days_in_month: 30, employment_days: 30, unpaid_days: '1.5', overtime_hours: '4.00',
  unpaid_breakdown: { absent: 1, unpaid_leave: '0.0', half_days: 1, half_day_counts: '0.5', late_days: 2, lates_converted: 0, unmarked: 2, unmarked_as_absent: 0 },
  prorated_gross: '25000.00', absence_deduction: '1250.00', overtime_pay: '576.92', bonus: '0.00', commission_sales: '0.00', commission_percent: null, commission: '0.00', additions: '0.00', additions_note: null,
  tds: '0.00', tds_manual: false, pf_employee: '1500.00', pf_employer: '1500.00', advance_recovery: '1000.00', advance_recovery_manual: false, other_deductions: '0.00', other_deductions_note: null,
  gross_earned: '24326.92', total_deductions: '2500.00', rounding: '0.08', net_pay: '21827.00', paid_amount: '0.00', remaining: '21827.00',
  warnings: [{ code: 'unmarked_days', blocking: false, days: 2, counted_as: 'present' }],
  ...overrides,
})

export const run = (overrides: Record<string, unknown> = {}) => ({
  id: 'run-1', number: 'PAY-000001', branch: { id: 'b-1', name: 'Main Branch' }, kind: 'salary', period: '2026-11', festival_name: null, bonus_percent: null,
  status: 'draft', employees: 2, totals: { gross: '44326.92', deductions: '2500.00', net: '41827.00', paid: '0.00', owed: '41827.00' },
  prepared_by: { id: 'u-9', name: 'Salma HR' }, approved_by: null, approved_at: null, cancelled_by: null, cancelled_at: null, notes: null, created_at: '2026-12-01T04:00:00Z',
  ...overrides,
})

export const runDetail = (overrides: Record<string, unknown> = {}) => ({
  ...run(overrides),
  lines: [
    line(),
    line({
      id: 'l-2', employee: { id: 'e-2', code: 'EMP-000002', name: 'Jamal Uddin', designation: 'Cashier' }, payment_method: 'bank', bank_name: 'City Bank', account_masked: '••••4321', unpaid_days: '0.0',
      unpaid_breakdown: {}, absence_deduction: '0.00', overtime_pay: '0.00', pf_employee: '0.00', pf_employer: '0.00', advance_recovery: '0.00', gross_earned: '20000.00', total_deductions: '0.00',
      rounding: '0.00', net_pay: '20000.00', remaining: '20000.00', warnings: [],
    }),
  ],
  totals_by_method: [
    { method: 'mobile', employees: 1, net: '21827.00', paid: '0.00' },
    { method: 'bank', employees: 1, net: '20000.00', paid: '0.00' },
  ],
  ...overrides,
})

export const advance = (overrides: Record<string, unknown> = {}) => ({
  id: 'adv-1', number: 'ADV-000001', employee: { id: 'e-1', code: 'EMP-000001', name: 'Karim Mia' }, branch_id: 'b-1', kind: 'advance', amount: '5000.00', given_on: '2026-10-05', method: 'cash', reference: null,
  installment_amount: '1000.00', start_period: '2026-11', recovered_amount: '0.00', remaining: '5000.00', status: 'open', reason: 'Medical need',
  created_by: { id: 'u-1', name: 'Rahim Uddin' }, created_at: '2026-10-05T04:00:00Z', cancelled_at: null,
  ...overrides,
})

export const payrollSettings = {
  weekly_off_days: [5], work_starts_at: '09:00', work_hours_per_day: '8.00', late_after_minutes: 15, half_day_after_minutes: 240, earned_leave_days_per: 18,
  branches: [],
  absence_basis: 'gross', half_day_counts: '0.50', late_days_per_absence: 0, unmarked_as: 'present', overtime_multiplier: '2.00', overtime_hours_basis: 208,
  pf_employee_percent: '0.00', pf_employer_percent: '0.00', round_net_to: '1', festival_bonus_percent: '100.00', festival_bonus_min_service_months: 12, festival_bonus_prorate: false,
  payroll_second_approver: false,
}

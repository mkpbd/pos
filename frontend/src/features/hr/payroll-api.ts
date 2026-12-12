import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, toPaginated } from '@/lib/api/client'
import type { PaymentMethod, Ref } from '@/features/hr/api'

/** HR2: salary structures, payroll runs, payments, advances and payslips (backend module Hr, routes under /hr). Amounts are NUMERIC strings. */

export const RUN_KINDS = ['salary', 'bonus'] as const
export const RUN_STATUSES = ['draft', 'approved', 'paid', 'cancelled'] as const
export const ADVANCE_KINDS = ['advance', 'loan'] as const
export const ADVANCE_STATUSES = ['open', 'settled', 'cancelled'] as const

export type RunKind = (typeof RUN_KINDS)[number]
export type RunStatus = (typeof RUN_STATUSES)[number]
export type AdvanceKind = (typeof ADVANCE_KINDS)[number]
export type AdvanceStatus = (typeof ADVANCE_STATUSES)[number]

export type SalaryAmounts = { basic: string; house_rent: string; medical: string; conveyance: string; other_allowance: string }

export type SalaryStructure = SalaryAmounts & {
  id: string
  effective_from: string
  gross: string
  tds_monthly: string
  pf_enabled: boolean
  notes: string | null
  created_by: Ref | null
  created_at: string
}

export type SalaryInput = SalaryAmounts & { effective_from: string; tds_monthly: string; pf_enabled: boolean; notes: string | null }

/** GET / POST /hr/employees/{id}/salary. `locked_through`: last day of the latest approved salary month (a new salary starts after it). */
export type SalaryPayload = { employee_id: string; current: SalaryStructure | null; history: SalaryStructure[]; locked_through: string | null }

/** `warnings` are codes with figures ({ code: 'unmarked_days', blocking: false, days: 3, counted_as: 'present' }). */
export type LineWarning = { code: string; blocking?: boolean } & Record<string, unknown>

/** How the unpaid days of a salary line add up (empty on a bonus run). */
export type UnpaidBreakdown = Partial<{
  absent: number
  unpaid_leave: string
  half_days: number
  half_day_counts: string
  late_days: number
  lates_converted: number
  unmarked: number
  unmarked_as_absent: number
}>

export type PayrollLine = {
  id: string
  employee: { id: string; code: string; name: string; designation: string | null }
  payment_method: PaymentMethod
  bank_name: string | null
  account_masked: string | null
  structure: SalaryAmounts & { gross: string; tds_monthly: string; pf_enabled: boolean }
  days_in_month: number
  employment_days: number
  unpaid_days: string
  unpaid_breakdown: UnpaidBreakdown
  overtime_hours: string
  prorated_gross: string
  absence_deduction: string
  overtime_pay: string
  bonus: string
  /** HR3c: sales commission — the net sales it was figured on and the percent at the time (null = none). */
  commission_sales: string
  commission_percent: string | null
  commission: string
  additions: string
  additions_note: string | null
  tds: string
  tds_manual: boolean
  pf_employee: string
  pf_employer: string
  advance_recovery: string
  advance_recovery_manual: boolean
  other_deductions: string
  other_deductions_note: string | null
  gross_earned: string
  total_deductions: string
  rounding: string
  net_pay: string
  paid_amount: string
  /** net_pay − paid_amount. */
  remaining: string
  warnings: LineWarning[]
}

export type MethodTotal = { method: PaymentMethod; employees: number; net: string; paid: string }

export type PayrollRun = {
  id: string
  number: string
  branch: Ref
  kind: RunKind
  period: string
  festival_name: string | null
  bonus_percent: string | null
  status: RunStatus
  employees: number
  totals: { gross: string; deductions: string; net: string; paid: string; owed: string }
  prepared_by: Ref | null
  approved_by: Ref | null
  approved_at: string | null
  cancelled_by: Ref | null
  cancelled_at: string | null
  notes: string | null
  created_at: string
}

export type PayrollRunDetail = PayrollRun & { lines: PayrollLine[]; totals_by_method: MethodTotal[] }

export type RunsParams = { page: number; branch_id?: string; period?: string; kind?: RunKind; status?: RunStatus }
export type NewRunInput = { branch_id: string; kind: RunKind; period: string; festival_name?: string; bonus_percent?: string }
/** Employees left out of a run: `meta.skipped` (`no_salary_structure`, or `not_eligible` for a bonus). */
export type SkippedEmployee = { employee_id: string; code: string; name: string; reason: string }

/** Only the changed fields; `tds` / `advance_recovery` NULL = back to the automatic figure. */
export type LineEdit = Partial<{ additions: string; additions_note: string | null; other_deductions: string; other_deductions_note: string | null; tds: string | null; advance_recovery: string | null }>

export type PayLine = { line_id: string; amount?: string; method?: PaymentMethod; reference?: string }
export type PayInput = { paid_on: string; method?: PaymentMethod; reference?: string } & ({ all: true } | { lines: PayLine[] })

export type Advance = {
  id: string
  number: string
  employee: { id: string; code: string | null; name: string | null }
  branch_id: string | null
  kind: AdvanceKind
  amount: string
  given_on: string
  method: PaymentMethod
  reference: string | null
  installment_amount: string
  start_period: string
  recovered_amount: string
  remaining: string
  status: AdvanceStatus
  reason: string | null
  created_by: Ref | null
  created_at: string
  cancelled_at: string | null
}

export type AdvanceRecovery = { id: string; run: { id: string; number: string; period: string; status: RunStatus }; amount: string; reversed: boolean; created_at: string }
export type AdvanceDetail = Advance & { recoveries: AdvanceRecovery[] }
export type AdvancesParams = { page: number; employee_id?: string; status?: AdvanceStatus }
export type AdvanceInput = { employee_id: string; kind: AdvanceKind; amount: string; given_on: string; method: PaymentMethod; reference: string | null; installment_amount: string; start_period: string; reason: string | null }

export type MyPayslip = {
  line_id: string
  run: { id: string; number: string; kind: RunKind; period: string; festival_name: string | null; status: RunStatus }
  net_pay: string
  paid_amount: string
  payslip_url: string
}

export const payrollKeys = {
  salary: (employeeId: string) => ['hr', 'salary', employeeId] as const,
  runs: (params: RunsParams) => ['hr', 'payroll-runs', params] as const,
  run: (id: string) => ['hr', 'payroll-run', id] as const,
  advances: (params: AdvancesParams) => ['hr', 'advances', params] as const,
  advance: (id: string) => ['hr', 'advance', id] as const,
  myPayslips: ['hr', 'my-payslips'] as const,
}

/** Document / file paths (downloaded with the session cookies). */
export const payslipPath = (runId: string, lineId: string) => `/hr/payroll-runs/${runId}/lines/${lineId}/payslip`
export const myPayslipPath = (lineId: string) => `/hr/me/payslips/${lineId}`
export const salarySheetPath = (runId: string) => `/hr/payroll-runs/${runId}/salary-sheet`
export const advicePath = (runId: string, method: 'bank' | 'mobile') => `/hr/payroll-runs/${runId}/advice?method=${method}&format=csv`

/** Every payroll write may change employees, advances and runs together. */
function useInvalidateHr() {
  const queryClient = useQueryClient()
  return () => void queryClient.invalidateQueries({ queryKey: ['hr'] })
}

export function useSalaryQuery(employeeId: string, enabled = true) {
  return useQuery({
    queryKey: payrollKeys.salary(employeeId),
    queryFn: ({ signal }) => api.get<SalaryPayload>(`/hr/employees/${employeeId}/salary`, { signal }).then((r) => r.data),
    enabled,
  })
}

export function useSaveSalaryMutation(employeeId: string) {
  const invalidate = useInvalidateHr()
  return useMutation({ mutationFn: (input: SalaryInput) => api.post<SalaryPayload>(`/hr/employees/${employeeId}/salary`, input).then((r) => r.data), onSuccess: invalidate })
}

export function usePayrollRunsQuery(params: RunsParams) {
  return useQuery({
    queryKey: payrollKeys.runs(params),
    queryFn: ({ signal }) => api.get<PayrollRun[]>('/hr/payroll-runs', { signal, query: params }).then(toPaginated),
    placeholderData: (previous) => previous,
  })
}

export function usePayrollRunQuery(id: string) {
  return useQuery({ queryKey: payrollKeys.run(id), queryFn: ({ signal }) => api.get<PayrollRunDetail>(`/hr/payroll-runs/${id}`, { signal }).then((r) => r.data) })
}

export function usePrepareRunMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: (input: NewRunInput) =>
      api.post<PayrollRunDetail>('/hr/payroll-runs', input).then((r) => ({ run: r.data, skipped: ((r.meta as { skipped?: SkippedEmployee[] }).skipped ?? []) })),
    onSuccess: invalidate,
  })
}

export function useEditLineMutation(runId: string) {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: ({ lineId, input }: { lineId: string; input: LineEdit }) => api.patch<PayrollRunDetail>(`/hr/payroll-runs/${runId}/lines/${lineId}`, input).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useRunActionMutation(runId: string) {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: (action: 'recalculate' | 'approve' | 'cancel') => api.post<PayrollRunDetail>(`/hr/payroll-runs/${runId}/${action}`, {}).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function usePayRunMutation(runId: string) {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: PayInput; idempotencyKey: string }) => api.post<PayrollRunDetail>(`/hr/payroll-runs/${runId}/pay`, input, { idempotencyKey }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useAdvancesQuery(params: AdvancesParams) {
  return useQuery({
    queryKey: payrollKeys.advances(params),
    queryFn: ({ signal }) => api.get<Advance[]>('/hr/advances', { signal, query: params }).then(toPaginated),
    placeholderData: (previous) => previous,
  })
}

export function useAdvanceQuery(id: string | null) {
  return useQuery({
    queryKey: payrollKeys.advance(id ?? ''),
    queryFn: ({ signal }) => api.get<AdvanceDetail>(`/hr/advances/${id}`, { signal }).then((r) => r.data),
    enabled: !!id,
  })
}

export function useGiveAdvanceMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: AdvanceInput; idempotencyKey: string }) => api.post<AdvanceDetail>('/hr/advances', input, { idempotencyKey }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useCancelAdvanceMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({ mutationFn: (id: string) => api.post<AdvanceDetail>(`/hr/advances/${id}/cancel`, {}).then((r) => r.data), onSuccess: invalidate })
}

export function useMyPayslipsQuery(enabled = true) {
  return useQuery({ queryKey: payrollKeys.myPayslips, queryFn: ({ signal }) => api.get<MyPayslip[]>('/hr/me/payslips', { signal }).then((r) => r.data), enabled })
}

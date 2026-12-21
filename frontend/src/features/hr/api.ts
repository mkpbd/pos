import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, toPaginated } from '@/lib/api/client'

/** HR1: staff records, attendance, leave and holidays (backend module Hr, routes under /hr). */

export type Ref = { id: string; name: string | null }

export const EMPLOYMENT_TYPES = ['permanent', 'probation', 'contract', 'part_time', 'daily'] as const
export const EMPLOYEE_STATUSES = ['active', 'on_leave', 'resigned', 'terminated'] as const
export const PAYMENT_METHODS = ['cash', 'bank', 'mobile'] as const
export const GENDERS = ['male', 'female', 'other'] as const
/** Marked on the sheet; `leave` comes only from an approved request. */
export const ATTENDANCE_STATUSES = ['present', 'late', 'half_day', 'absent', 'weekly_off', 'holiday', 'leave'] as const
export const LEAVE_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const

export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number]
export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[number]
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]
export type Gender = (typeof GENDERS)[number]
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number]
export type LeaveStatus = (typeof LEAVE_STATUSES)[number]

/** A list row: NID / bank account / wallet always masked. */
export type Employee = {
  id: string
  code: string
  name: string
  name_bn: string | null
  branch: Ref
  department: Ref | null
  designation: Ref | null
  user: Ref | null
  phone: string
  email: string | null
  employment_type: EmploymentType
  joined_on: string
  status: EmployeeStatus
  payment_method: PaymentMethod
  nid: string | null
  bank_account: string | null
  mobile_wallet: string | null
  /** HR2: the current gross salary, sent only to payroll.view (absent otherwise). */
  gross_salary?: string | null
  /** HR3c: percent of net till sales paid as commission, sent only to payroll.view (absent otherwise). */
  commission_percent?: string | null
}

/** The profile: the numbers in full only for hr.manage (`numbers_masked` false). */
export type EmployeeDetail = Employee & {
  numbers_masked: boolean
  date_of_birth: string | null
  gender: Gender | null
  address: string | null
  emergency_contact: { name: string | null; phone: string | null }
  confirmed_on: string | null
  left_on: string | null
  leaving_reason: string | null
  bank_name: string | null
  notes: string | null
  created_at: string
}

export type EmployeeInput = {
  branch_id: string
  user_id: string | null
  name: string
  name_bn: string | null
  phone: string
  email: string | null
  nid: string | null
  date_of_birth: string | null
  gender: Gender | null
  address: string | null
  emergency_contact_name: string | null
  emergency_contact_phone: string | null
  department_id: string | null
  designation_id: string | null
  employment_type: EmploymentType
  joined_on: string
  confirmed_on: string | null
  status?: 'active' | 'on_leave'
  payment_method: PaymentMethod
  bank_name: string | null
  bank_account: string | null
  mobile_wallet: string | null
  /** HR3c: only payroll.manage may set it (ignored otherwise). */
  commission_percent?: string | null
  notes: string | null
}

/** HR3c: an employee's sales commission for a month. */
export type CommissionRow = {
  employee_id: string
  code: string
  name: string
  user_id: string
  percent: string
  sale_count: number
  sales: string
  returns: string
  net: string
  commission: string
}

export type CommissionTotals = { sales: string; returns: string; net: string; commission: string }

export type EmployeesParams = { page: number; per_page?: number; branch_id?: string; department_id?: string; designation_id?: string; status?: EmployeeStatus; search?: string }

export type OrgUnitKind = 'departments' | 'designations'
export type OrgUnit = { id: string; name: string; employees?: number }

/** HR3b: what the day expects — the rostered shift, a rostered day off, or the usual hours of the HR settings. */
export type Duty = {
  kind: 'shift' | 'off' | 'usual'
  shift: { id: string; code: string; name: string; starts_at: string; ends_at: string; crosses_midnight: boolean; color: string | null } | null
  starts_at: string | null
  ends_at: string | null
  work_minutes: number
}

export type SheetRow = {
  employee: { id: string; code: string; name: string; name_bn: string | null; designation: string | null; linked: boolean }
  marked: boolean
  /** The saved status, or the default (leave / holiday / weekly_off); NULL = unmarked. */
  status: AttendanceStatus | null
  default_status: AttendanceStatus | null
  duty: Duty
  clock_in_at: string | null
  clock_out_at: string | null
  worked_minutes: number | null
  late_minutes: number
  early_minutes: number
  suggested_overtime_minutes: number
  overtime_minutes: number
  source: 'sheet' | 'clock' | 'leave' | 'system' | 'import' | null
  note: string | null
  /** HR3b: set once a manager changed the clock times by hand (a device import then leaves the row alone). */
  corrected_at: string | null
  leave_request_id: string | null
}

export type AttendanceSheet = { branch_id: string; date: string; day: 'holiday' | 'weekly_off' | null; holiday: string | null; rows: SheetRow[] }

export type SheetRowInput = {
  employee_id: string
  status: AttendanceStatus
  clock_in_at?: string | null
  clock_out_at?: string | null
  overtime_minutes?: number | null
  note?: string | null
}

export type SummaryRow = {
  employee_id: string
  code: string
  name: string
  days_in_month: number
  employment_days: number
  present: number
  late: number
  half_day: number
  absent: number
  leave_paid: string
  leave_unpaid: string
  holidays: number
  weekly_off: number
  unmarked: number
  worked_minutes: number
  worked_hours: string
  overtime_minutes: number
  overtime_hours: string
  late_minutes: number
  early_leave: number
  early_minutes: number
}

/** HR3b: the result of a device punch import (or its dry run). */
export type ImportPunchesResult = {
  dry_run: boolean
  rows: number
  employees: number
  days: number
  created: number
  updated: number
  unchanged: number
  skipped: { future: number; not_employed: number; corrected: number; leave: number }
  unknown_ids: string[]
  bad_rows: { line: number; reason: string }[]
  preview: {
    employee: { id: string; code: string; name: string }
    date: string
    clock_in_at: string
    clock_out_at: string | null
    status: string | null
    late_minutes: number
    early_minutes: number
    action: 'created' | 'updated' | 'unchanged' | 'skipped'
    reason: 'future' | 'not_employed' | 'corrected' | 'leave' | null
  }[]
}

/** HR3b: one employee of the late / absence report with the days behind the counts. */
export type LateAbsenceRow = {
  employee_id: string
  code: string
  name: string
  late: number
  late_minutes: number
  early_leave: number
  early_minutes: number
  half_day: number
  absent: number
  unmarked: number
  days: { date: string; status: string; shift: string | null; clock_in_at: string | null; clock_out_at: string | null; late_minutes: number; early_minutes: number }[]
}

export type MonthSheet = { month: string; dates: string[]; legend: Record<string, string>; employees: { id: string; code: string; name: string; days: Record<string, string | null> }[] }

export type AttendanceDay = {
  id: string
  employee_id: string
  branch_id: string
  date: string
  status: AttendanceStatus
  shift_id: string | null
  clock_in_at: string | null
  clock_out_at: string | null
  worked_minutes: number | null
  late_minutes: number
  early_minutes: number
  suggested_overtime_minutes: number
  overtime_minutes: number
  source: string
}

export type MyClock = {
  employee: { id: string; code: string; name: string; branch_id: string; status: EmployeeStatus } | null
  date: string
  /** HR3b: today's duty (NULL when not linked). */
  duty: Duty | null
  /** Today's row — or yesterday's night shift while it is still open. */
  today: AttendanceDay | null
}

export type LeaveType = {
  id: string
  name: string
  code: string
  paid: boolean
  days_per_year: string | null
  accrual: 'fixed' | 'earned'
  carry_forward_max: string | null
  requires_document: boolean
  is_active: boolean
}

export type LeaveRequest = {
  id: string
  employee: { id: string; code: string; name: string; branch_id: string } | null
  leave_type: { id: string; name: string; code: string; paid: boolean } | null
  starts_on: string
  ends_on: string
  half_day: boolean
  days: string
  reason: string | null
  status: LeaveStatus
  requested_by: Ref | null
  decided_by: Ref | null
  decided_at: string | null
  decision_note: string | null
  created_at: string
  /** HR-01: the caller may approve it (pending, leave.approve, not their own unless Organization Admin). Absent before HR-01. */
  can_approve?: boolean
}

export type LeaveRequestsParams = { page: number; employee_id?: string; status?: LeaveStatus; leave_type_id?: string; branch_id?: string; from?: string; to?: string }

export type LeaveRequestInput = { employee_id?: string; leave_type_id: string; starts_on: string; ends_on: string; half_day: boolean; reason: string | null }

export type LeaveBalance = {
  leave_type: { id: string; name: string; code: string; paid: boolean }
  limited: boolean
  entitled: string | null
  carried_forward: string | null
  taken: string
  pending: string
  remaining: string | null
}

export type Holiday = { id: string; date: string; name: string; branch_id: string | null }
export type HolidayInput = { date: string; name: string; branch_id: string | null }

export type HrSettings = Partial<PayrollSettings> & {
  weekly_off_days: number[]
  work_starts_at: string
  work_hours_per_day: string
  late_after_minutes: number
  half_day_after_minutes: number
  earned_leave_days_per: number
  branches: { id: string; name: string; weekly_off_days: number[] | null }[]
}
export type HrSettingsInput = Omit<HrSettings, 'branches'>

/** HR2 payroll settings (on hr_settings): how a month's salary is worked out. */
export type PayrollSettings = {
  absence_basis: 'gross' | 'basic'
  half_day_counts: string
  late_days_per_absence: number
  unmarked_as: 'present' | 'absent'
  overtime_multiplier: string
  overtime_hours_basis: number
  pf_employee_percent: string
  pf_employer_percent: string
  round_net_to: '1' | '0.01'
  festival_bonus_percent: string
  festival_bonus_min_service_months: number
  festival_bonus_prorate: boolean
  /** True: the preparer of a run may not approve it (SELF_APPROVAL). */
  payroll_second_approver: boolean
}

export const hrKeys = {
  all: ['hr'] as const,
  employees: (params: EmployeesParams) => ['hr', 'employees', params] as const,
  employee: (id: string) => ['hr', 'employee', id] as const,
  units: (kind: OrgUnitKind) => ['hr', 'units', kind] as const,
  sheet: (branchId: string, date: string) => ['hr', 'sheet', branchId, date] as const,
  summary: (branchId: string, month: string) => ['hr', 'summary', branchId, month] as const,
  monthSheet: (branchId: string, month: string) => ['hr', 'month-sheet', branchId, month] as const,
  lateAbsence: (branchId: string, month: string) => ['hr', 'late-absence', branchId, month] as const,
  commission: (branchId: string, month: string) => ['hr', 'commission', branchId, month] as const,
  me: ['hr', 'me'] as const,
  leaveTypes: ['hr', 'leave-types'] as const,
  leaveRequests: (params: LeaveRequestsParams) => ['hr', 'leave-requests', params] as const,
  balances: (employeeId: string, year: number) => ['hr', 'balances', employeeId, year] as const,
  holidays: (year: number) => ['hr', 'holidays', year] as const,
  settings: ['hr', 'settings'] as const,
}

/** Everything under /hr may change together (leave writes attendance rows, etc.). */
function useInvalidateHr() {
  const queryClient = useQueryClient()
  return () => void queryClient.invalidateQueries({ queryKey: hrKeys.all })
}

/** Query string of GET /hr/employees — shared by the list and its export. */
export function employeesListQuery(params: Omit<EmployeesParams, 'page'> & { page?: number }) {
  return { ...params }
}

export function useEmployeesQuery(params: EmployeesParams, enabled = true) {
  return useQuery({
    queryKey: hrKeys.employees(params),
    queryFn: ({ signal }) => api.get<Employee[]>('/hr/employees', { signal, query: employeesListQuery(params) }).then(toPaginated),
    placeholderData: (previous) => previous,
    enabled,
  })
}

export function useEmployeeQuery(id: string) {
  return useQuery({
    queryKey: hrKeys.employee(id),
    queryFn: ({ signal }) => api.get<EmployeeDetail>(`/hr/employees/${id}`, { signal }).then((r) => r.data),
  })
}

export function useSaveEmployeeMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: Partial<EmployeeInput> }) =>
      (id ? api.patch<EmployeeDetail>(`/hr/employees/${id}`, input) : api.post<EmployeeDetail>('/hr/employees', input)).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useLeaveCompanyMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string; left_on: string; status: 'resigned' | 'terminated'; reason: string }) =>
      api.post<EmployeeDetail>(`/hr/employees/${id}/leave-company`, input).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useOrgUnitsQuery(kind: OrgUnitKind, enabled = true) {
  return useQuery({
    queryKey: hrKeys.units(kind),
    queryFn: ({ signal }) => api.get<OrgUnit[]>(`/hr/${kind}`, { signal }).then((r) => r.data),
    enabled,
  })
}

export function useSaveOrgUnitMutation(kind: OrgUnitKind) {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: ({ id, name }: { id?: string; name: string }) => (id ? api.put<OrgUnit>(`/hr/${kind}/${id}`, { name }) : api.post<OrgUnit>(`/hr/${kind}`, { name })).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useDeleteOrgUnitMutation(kind: OrgUnitKind) {
  const invalidate = useInvalidateHr()
  return useMutation({ mutationFn: (id: string) => api.delete(`/hr/${kind}/${id}`), onSuccess: invalidate })
}

export function useAttendanceSheetQuery(branchId: string | null, date: string, enabled = true) {
  return useQuery({
    queryKey: hrKeys.sheet(branchId ?? '', date),
    queryFn: ({ signal }) => api.get<AttendanceSheet>('/hr/attendance', { signal, query: { branch_id: branchId, date } }).then((r) => r.data),
    enabled: enabled && !!branchId,
  })
}

export function useSaveSheetMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: (input: { branch_id: string; date: string; rows: SheetRowInput[] }) =>
      api.put<AttendanceSheet>('/hr/attendance', input).then((r) => ({ sheet: r.data, changed: Number((r.meta as { changed?: number }).changed ?? 0) })),
    onSuccess: invalidate,
  })
}

export function useAttendanceSummaryQuery(branchId: string | null, month: string, enabled = true) {
  return useQuery({
    queryKey: hrKeys.summary(branchId ?? '', month),
    queryFn: ({ signal }) => api.get<SummaryRow[]>('/hr/attendance/summary', { signal, query: { branch_id: branchId, month } }).then((r) => r.data),
    enabled: enabled && !!branchId,
  })
}

export function useMonthSheetQuery(branchId: string | null, month: string, enabled = true) {
  return useQuery({
    queryKey: hrKeys.monthSheet(branchId ?? '', month),
    queryFn: ({ signal }) => api.get<MonthSheet>('/hr/reports/attendance-sheet', { signal, query: { branch_id: branchId, month } }).then((r) => r.data),
    enabled: enabled && !!branchId,
  })
}

/** HR3b: the late / absence report of a branch and month. */
/** HR3c: the month's sales commission of the branch (payroll.view). */
export function useCommissionQuery(branchId: string | null, month: string) {
  return useQuery({
    queryKey: hrKeys.commission(branchId ?? '', month),
    queryFn: ({ signal }) => api.get<CommissionRow[]>('/hr/commission', { signal, query: { branch_id: branchId, month } }).then((r) => ({ rows: r.data, totals: (r.meta as { totals?: CommissionTotals }).totals ?? null })),
    enabled: !!branchId,
  })
}

export function useLateAbsenceQuery(branchId: string | null, month: string, enabled = true) {
  return useQuery({
    queryKey: hrKeys.lateAbsence(branchId ?? '', month),
    queryFn: ({ signal }) => api.get<LateAbsenceRow[]>('/hr/reports/late-absence', { signal, query: { branch_id: branchId, month } }).then((r) => r.data),
    enabled: enabled && !!branchId,
  })
}

/** HR3b: a fingerprint device's punch CSV; `dryRun` checks without writing. */
export function useImportPunchesMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: ({ branchId, file, dryRun }: { branchId: string; file: File; dryRun: boolean }) => {
      const body = new FormData()
      body.append('branch_id', branchId)
      body.append('file', file)
      body.append('dry_run', dryRun ? '1' : '0')
      return api.post<ImportPunchesResult>('/hr/attendance/import', body).then((r) => r.data)
    },
    onSuccess: (result) => { if (!result.dry_run) invalidate() },
  })
}

/** The signed-in user's linked employee and today's row (no permission needed). */
export function useMyClockQuery(enabled = true) {
  return useQuery({
    queryKey: hrKeys.me,
    queryFn: ({ signal }) => api.get<MyClock>('/hr/me', { signal }).then((r) => r.data),
    enabled,
  })
}

/** Without `employee_id`: the caller themselves; another employee needs attendance.manage and their PIN. */
export function useClockMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: (input: { action: 'in' | 'out'; pin?: string; employee_id?: string }) => api.post<AttendanceDay>('/hr/attendance/clock', input).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useLeaveTypesQuery(enabled = true) {
  return useQuery({
    queryKey: hrKeys.leaveTypes,
    queryFn: ({ signal }) => api.get<LeaveType[]>('/hr/leave-types', { signal }).then((r) => r.data),
    enabled,
  })
}

export function useSaveLeaveTypeMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: Partial<Omit<LeaveType, 'id'>> }) =>
      (id ? api.put<LeaveType>(`/hr/leave-types/${id}`, input) : api.post<LeaveType>('/hr/leave-types', input)).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useDeleteLeaveTypeMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({ mutationFn: (id: string) => api.delete(`/hr/leave-types/${id}`), onSuccess: invalidate })
}

export function useLeaveRequestsQuery(params: LeaveRequestsParams, enabled = true) {
  return useQuery({
    queryKey: hrKeys.leaveRequests(params),
    queryFn: ({ signal }) => api.get<LeaveRequest[]>('/hr/leave-requests', { signal, query: params }).then(toPaginated),
    placeholderData: (previous) => previous,
    enabled,
  })
}

export function useRequestLeaveMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({ mutationFn: (input: LeaveRequestInput) => api.post<LeaveRequest>('/hr/leave-requests', input).then((r) => r.data), onSuccess: invalidate })
}

export function useDecideLeaveMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: ({ id, decision, note }: { id: string; decision: 'approve' | 'reject' | 'cancel'; note: string | null }) =>
      api.post<LeaveRequest>(`/hr/leave-requests/${id}/${decision}`, { note }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useLeaveBalancesQuery(employeeId: string | null | undefined, year: number) {
  return useQuery({
    queryKey: hrKeys.balances(employeeId ?? '', year),
    queryFn: ({ signal }) => api.get<{ employee_id: string; year: number; balances: LeaveBalance[] }>(`/hr/employees/${employeeId}/leave-balances`, { signal, query: { year } }).then((r) => r.data.balances),
    enabled: !!employeeId,
  })
}

export function useHolidaysQuery(year: number) {
  return useQuery({
    queryKey: hrKeys.holidays(year),
    queryFn: ({ signal }) => api.get<Holiday[]>('/hr/holidays', { signal, query: { year } }).then((r) => r.data),
  })
}

export function useSaveHolidayMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: HolidayInput }) =>
      (id ? api.put<Holiday>(`/hr/holidays/${id}`, { name: input.name }) : api.post<Holiday>('/hr/holidays', input)).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useBulkHolidaysMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: (holidays: HolidayInput[]) => api.post<{ created: Holiday[]; skipped: number }>('/hr/holidays/bulk', { holidays }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useDeleteHolidayMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({ mutationFn: (id: string) => api.delete(`/hr/holidays/${id}`), onSuccess: invalidate })
}

export function useHrSettingsQuery(enabled = true) {
  return useQuery({ queryKey: hrKeys.settings, queryFn: ({ signal }) => api.get<HrSettings>('/hr/settings', { signal }).then((r) => r.data), enabled })
}

export function useSaveHrSettingsMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({ mutationFn: (input: Partial<HrSettingsInput>) => api.put<HrSettings>('/hr/settings', input).then((r) => r.data), onSuccess: invalidate })
}

export function useSaveBranchOffDaysMutation() {
  const invalidate = useInvalidateHr()
  return useMutation({
    mutationFn: ({ branchId, days }: { branchId: string; days: number[] | null }) => api.put<HrSettings>(`/hr/settings/branches/${branchId}`, { weekly_off_days: days }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

/** Org users to link to an employee (needs users.view); the server refuses a user already linked. */
export function useUserSearchQuery(search: string, enabled: boolean) {
  return useQuery({
    queryKey: ['hr', 'user-search', search],
    queryFn: ({ signal }) => api.get<{ id: string; name: string; email: string }[]>('/users', { signal, query: { search: search || undefined, status: 'active', per_page: 10 } }).then((r) => r.data),
    enabled,
  })
}

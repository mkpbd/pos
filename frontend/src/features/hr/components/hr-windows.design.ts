import { fields, inPlace, needed, windowButtons, windowHead, windowPart, type PageParts } from '@/features/app-designs/parts'

/*
 * U5b: the windows of the HR pages (features/app-designs/windows.ts). An input's id is its name in
 * what the window sends, a button's the one its `PageItem` has.
 *
 * Not here: the windows that pay or approve (an advance, paying a run, deciding a leave request),
 * those of attendance and the roster, which come with their protected pages (U8), and the list of
 * departments and designations, which is no form.
 */

const buttons = windowButtons({ cancel: 'appDesigns.field.cancel', submit: needed('appDesigns.field.submit') })
const heading = inPlace('appDesigns.field.heading')

/**
 * One employee, new or edited (./employee-form.tsx), opened from the list and from the employee's
 * own page. Its three blocks are parts of one form; its title says the employee's name.
 */
export const employeeWindowParts: PageParts = {
  header: windowHead('live', false),
  personal: windowPart(
    'hr.form.personal',
    {
      required_note: inPlace('common.requiredNote'),
      heading,
      ...fields({
        name: needed('hr.field.name'),
        name_bn: 'hr.field.nameBn',
        phone: needed('hr.field.phone'),
        email: 'hr.field.email',
        nid: 'hr.field.nid',
        date_of_birth: 'hr.field.dateOfBirth',
        gender: 'hr.field.gender',
        emergency_contact_name: 'hr.field.emergencyName',
        emergency_contact_phone: 'hr.field.emergencyPhone',
        address: 'hr.field.address',
      }),
    },
    { required: true },
  ),
  job: windowPart(
    'hr.form.job',
    {
      heading,
      ...fields({
        branch_id: needed('hr.field.branch'),
        employment_type: needed('hr.field.employmentType'),
        department_id: 'hr.field.department',
        designation_id: 'hr.field.designation',
        joined_on: needed('hr.field.joinedOn'),
        confirmed_on: 'hr.field.confirmedOn',
        status: 'hr.field.status',
      }),
      // The search for a sign-in user is a block of its own (`UserPicker`): it keeps its place.
      user_id: inPlace('hr.field.user', { help: true }),
    },
    { required: true },
  ),
  pay: windowPart('hr.form.pay', {
    heading,
    ...fields({
      payment_method: 'hr.field.paymentMethod',
      mobile_wallet: 'hr.field.mobileWallet',
      bank_name: 'hr.field.bankName',
      bank_account: 'hr.field.bankAccount',
      commission_percent: 'hr.field.commissionPercent',
      notes: 'hr.field.notes',
    }),
  }),
  footer: buttons,
}

/** An employee leaves the company (features/hr/pages/employee-page.tsx). Its title says the employee's name. */
export const leaveCompanyWindowParts: PageParts = {
  header: windowHead('live'),
  form: windowPart(
    'appDesigns.part.windowForm',
    fields({
      left_on: needed('hr.leaveCompany.lastDay'),
      status: needed('hr.leaveCompany.kind'),
      reason: needed('hr.leaveCompany.reason'),
    }),
    { required: true },
  ),
  footer: buttons,
}

/** A new salary for an employee (./salary-tab.tsx). The gross is counted from the inputs above it. */
export const salaryWindowParts: PageParts = {
  header: windowHead(),
  form: windowPart(
    'appDesigns.part.windowForm',
    fields({
      effective_from: needed('hr.salary.effectiveFrom'),
      basic: needed('hr.salary.basic'),
      house_rent: 'hr.salary.houseRent',
      medical: 'hr.salary.medical',
      conveyance: 'hr.salary.conveyance',
      other_allowance: 'hr.salary.other',
      gross: { label: 'hr.salary.gross', help: undefined },
      tds_monthly: 'hr.salary.tds',
      pf_enabled: { label: 'hr.salary.pf', help: undefined },
      notes: 'hr.field.notes',
    }),
    { required: true },
  ),
  footer: buttons,
}

const leaveRequest = {
  leave_type_id: needed('hr.leave.type'),
  starts_on: needed('hr.leave.from'),
  ends_on: needed('hr.leave.to'),
  // The count of days below the tick box says what was chosen.
  half_day: { label: 'hr.leave.halfDay', help: undefined },
  reason: 'hr.leave.reason',
} as const

/** A leave request of one's own (./leave-request-dialog.tsx, opened from My leave). */
export const leaveRequestWindowParts: PageParts = {
  header: windowHead(),
  form: windowPart('appDesigns.part.windowForm', fields(leaveRequest), { required: true }),
  footer: buttons,
}

/** The same window for an employee chosen in it (opened from Leave requests). */
export const leaveForStaffWindowParts: PageParts = {
  header: windowHead(),
  form: windowPart('appDesigns.part.windowForm', fields({ employee_id: needed('hr.col.employee'), ...leaveRequest }), { required: true }),
  footer: buttons,
}

/** One holiday, new or edited (features/hr/pages/holidays-page.tsx). */
export const holidayWindowParts: PageParts = {
  header: windowHead(),
  form: windowPart(
    'appDesigns.part.windowForm',
    fields({
      date: needed('hr.holidays.date'),
      name: needed('hr.holidays.name'),
      branch_id: 'hr.holidays.appliesTo',
    }),
    { required: true },
  ),
  footer: buttons,
}

/** Many holidays at once, a line each (features/hr/pages/holidays-page.tsx). */
export const holidaysBulkWindowParts: PageParts = {
  header: windowHead(),
  form: windowPart(
    'appDesigns.part.windowForm',
    fields({
      holidays: needed('hr.holidays.bulkLabel'),
      branch_id: 'hr.holidays.appliesTo',
    }),
    { required: true },
  ),
  footer: buttons,
}

/** One shift, new or edited (features/hr/pages/shifts-page.tsx). */
export const shiftWindowParts: PageParts = {
  header: windowHead('words', false),
  form: windowPart(
    'appDesigns.part.windowForm',
    fields({
      name: needed('hr.shifts.name'),
      code: needed('hr.shifts.code'),
      starts_at: needed('hr.shifts.start'),
      ends_at: needed('hr.shifts.end'),
      break_minutes: 'hr.shifts.break',
      color: 'hr.shifts.color',
      branch_id: { label: 'hr.shifts.branch', help: undefined },
      is_active: { label: 'hr.shifts.active', help: undefined },
    }),
    { required: true },
  ),
  footer: buttons,
}

/** A type of leave, new or edited, opened from HR settings (../pages/hr-settings-page.tsx); its title says the name of one there is. */
export const leaveTypeWindowParts: PageParts = {
  header: windowHead('live', false),
  form: windowPart(
    'appDesigns.part.windowForm',
    fields({
      name: needed('hr.settings.typeName'),
      code: needed('hr.settings.typeCode'),
      accrual: needed('hr.settings.accrual'),
      days_per_year: 'hr.settings.daysPerYear',
      carry_forward_max: 'hr.settings.carryForward',
      paid: { label: 'hr.settings.paid', help: undefined },
      requires_document: { label: 'hr.settings.requiresDocument', help: undefined },
      is_active: { label: 'hr.settings.active', help: undefined },
    }),
    { required: true },
  ),
  footer: buttons,
}

/** A new payroll run: it is prepared, not paid (features/hr/pages/payroll-runs-page.tsx). */
export const payrollRunWindowParts: PageParts = {
  header: windowHead(),
  form: windowPart(
    'appDesigns.part.windowForm',
    fields({
      branch_id: needed('hr.field.branch', { help: undefined }),
      kind: needed('hr.payroll.kind', { help: undefined }),
      period: needed('hr.payroll.period'),
      festival_name: 'hr.payroll.festival',
      bonus_percent: 'hr.payroll.bonusPercent',
    }),
    { required: true },
  ),
  footer: buttons,
}

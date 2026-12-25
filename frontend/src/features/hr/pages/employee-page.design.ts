import { header, inPlace, list, needed, part, tabs, values, wordless, type PageParts } from '@/features/app-designs/parts'

/** /hr/employees/:employeeId */
export const employeeParts: PageParts = {
  header: header({
    back: 'hr.profile.back',
    // Both decide what the payroll pays, and are nowhere else.
    edit: needed('hr.profile.edit'),
    leave_company: needed('hr.leaveCompany.open'),
  }),
  tabs: tabs(),
  status: part('hr.field.status', {
    status: needed('hr.field.status', { words: false }),
    branch: wordless('hr.field.branch'),
  }, { required: true }),
  // The page's own tabs (`tabs` are the links to the other HR pages). Each has something to show; who does not want one leaves out its button.
  profile_tabs: tabs({
    details: needed('hr.profile.details'),
    attendance: 'hr.profile.attendance',
    leave: 'hr.profile.leave',
    // A salary is set nowhere else.
    salary: needed('hr.profile.salary'),
  }, { label: 'appDesigns.hr.profileTabs', required: true }),
  details: part('hr.profile.details', {
    note: inPlace('appDesigns.hr.hiddenNumbers'),
    ...values({
      name_bn: 'hr.field.nameBn',
      phone: 'hr.field.phone',
      email: 'hr.field.email',
      nid: 'hr.field.nid',
      date_of_birth: 'hr.field.dateOfBirth',
      gender: 'hr.field.gender',
      branch: 'hr.field.branch',
      department: 'hr.field.department',
      designation: 'hr.field.designation',
      employment_type: 'hr.field.employmentType',
      joined_on: 'hr.field.joinedOn',
      confirmed_on: 'hr.field.confirmedOn',
      user: 'hr.field.user',
      emergency_contact: 'hr.field.emergencyName',
      payment_method: 'hr.field.paymentMethod',
      gross_salary: 'hr.col.grossSalary',
      bank_name: 'hr.field.bankName',
      bank_account: 'hr.field.bankAccount',
      mobile_wallet: 'hr.field.mobileWallet',
      address: 'hr.field.address',
      notes: 'hr.field.notes',
    }),
    // Nothing else says when and why somebody left.
    left: inPlace('hr.leaveCompany.lastDay', { required: true, words: false }),
  }, { required: true }),
  attendance: part('hr.profile.attendance', {
    // What the figures are of.
    month: inPlace('hr.summary.month', { required: true, words: false }),
    present: 'hr.summary.present',
    late: 'hr.summary.late',
    half_day: 'hr.summary.halfDay',
    absent: 'hr.summary.absent',
    leave_paid: 'hr.summary.paidLeave',
    leave_unpaid: 'hr.summary.unpaidLeave',
    holidays: 'hr.summary.holidays',
    weekly_off: 'hr.summary.weeklyOff',
    worked_hours: 'hr.summary.workedHours',
    overtime_hours: 'hr.summary.overtimeHours',
    days: inPlace('hr.profile.dayStrip', { words: false }),
  }, { required: true }),
  balances: list({
    // With the year they are of.
    heading: inPlace('appDesigns.field.title', { required: true, words: false }),
    type: needed('hr.balance.type'),
    entitled: 'hr.balance.entitled',
    carried: 'hr.balance.carried',
    taken: 'hr.balance.taken',
    pending: 'hr.balance.pending',
    remaining: 'hr.balance.remaining',
  }, { label: 'appDesigns.hr.balances', required: undefined }),
  table: list({
    heading: inPlace('appDesigns.field.title'),
    type: needed('hr.leave.type'),
    dates: needed('hr.leave.dates'),
    days: 'hr.leave.days',
    status: needed('hr.col.status'),
  }, { label: 'hr.profile.requests' }),
  salary: part('hr.salary.title', {
    heading: inPlace('appDesigns.field.title', { words: false }),
    create: inPlace('hr.salary.new', { required: true }),
    note: inPlace('appDesigns.part.note', { words: false }),
    ...values({
      basic: 'hr.salary.basic',
      house_rent: 'hr.salary.houseRent',
      medical: 'hr.salary.medical',
      conveyance: 'hr.salary.conveyance',
      other_allowance: 'hr.salary.other',
      gross: 'hr.salary.gross',
      tds_monthly: 'hr.salary.tds',
      pf_enabled: 'hr.salary.pfShort',
    }),
  }, { required: true }),
  salary_history: list({
    heading: inPlace('appDesigns.field.title'),
    effective_from: needed('hr.salary.effectiveFrom'),
    basic: 'hr.salary.basic',
    gross: 'hr.salary.gross',
    tds_monthly: 'hr.salary.tds',
    set_by: 'hr.salary.setBy',
  }, { label: 'hr.salary.history' }),
}

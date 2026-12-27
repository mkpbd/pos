import { card, columns, fields, header, inPlace, needed, part, tabs, type PageParts } from '@/features/app-designs/parts'

/**
 * /hr/settings: nowhere else can these be set, so each card stays, and so does what the forms do not
 * take empty and what a salary is worked out with. The window of a leave type is one of its own
 * (../components/hr-windows.design.ts).
 */
export const hrSettingsParts: PageParts = {
  header: header(),
  tabs: tabs(),
  // It also says that the settings load, or that they could not.
  general: card('hr.settings.general', {
    ...fields({
      weekly_off_days: { label: 'hr.settings.weeklyOff', help: undefined },
      work_starts_at: needed('hr.settings.workStarts'),
      work_hours_per_day: needed('hr.settings.workHours'),
      late_after_minutes: needed('hr.settings.lateAfter'),
      half_day_after_minutes: needed('hr.settings.halfDayAfter'),
      earned_leave_days_per: needed('hr.settings.earnedPer'),
    }),
    save: needed('hr.settings.save'),
  }, { required: true }),
  branches: card('hr.settings.branches', {
    own_days: needed('hr.settings.ownDays', { fixed: true }),
  }, { required: true }),
  leave_types: part('hr.settings.leaveTypes', {
    heading: inPlace('appDesigns.field.heading'),
    create: needed('appDesigns.field.create', { fixed: true }),
    ...columns({
      name: needed('hr.settings.typeName'),
      days_per_year: 'hr.settings.daysPerYear',
      carry_forward_max: 'hr.settings.carryForward',
      status: 'hr.col.status',
      actions: needed('hr.actions', { words: false }),
    }),
  }, { required: true }),
  payroll: card('hr.settings.payroll.title', {
    ...fields({
      absence_basis: needed('hr.settings.payroll.absence_basis'),
      half_day_counts: needed('hr.settings.payroll.half_day_counts'),
      late_days_per_absence: needed('hr.settings.payroll.late_days_per_absence'),
      unmarked_as: needed('hr.settings.payroll.unmarked_as'),
      overtime_multiplier: needed('hr.settings.payroll.overtime_multiplier'),
      overtime_hours_basis: needed('hr.settings.payroll.overtime_hours_basis'),
      pf_employee_percent: needed('hr.settings.payroll.pf_employee_percent'),
      pf_employer_percent: needed('hr.settings.payroll.pf_employer_percent'),
      round_net_to: needed('hr.settings.payroll.round_net_to'),
      festival_bonus_percent: needed('hr.settings.payroll.festival_bonus_percent'),
      festival_bonus_min_months: needed('hr.settings.payroll.festival_bonus_min_service_months'),
      festival_bonus_prorate: needed('hr.settings.payroll.festival_bonus_prorate', { help: undefined }),
      payroll_second_approver: needed('hr.settings.payroll.payroll_second_approver'),
    }),
    save: needed('hr.settings.payroll.save'),
  }, { required: true, gap: 0 }),
}

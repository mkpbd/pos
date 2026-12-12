import type { AttendanceDay, Duty, EmployeeStatus, SummaryRow } from '@/features/hr/api'
import type { AdminMessageKey, AdminTranslate } from '@/i18n/types'

/** HR1 helpers shared by the HR screens (kept out of component files for fast refresh). */

/** Today in the browser's zone (YYYY-MM-DD); the organization works in one zone. */
export const todayIso = () => new Date().toLocaleDateString('en-CA')

/** An ISO time as "HH:mm" in the browser's zone ('' when empty). */
export function hhmm(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** A date + "HH:mm" in the browser's zone as an ISO instant. */
export const atTime = (date: string, time: string) => new Date(`${date}T${time}:00`).toISOString()

/** Calendar days from `from` to `to` inclusive (0 when the range is invalid). */
export function calendarDays(from: string, to: string): number {
  if (!from || !to || to < from) return 0
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
}

const LINE = /^(\d{4}-\d{2}-\d{2})\s+(.+)$/

/** "YYYY-MM-DD Name" per line (blank lines ignored); the 1-based numbers of bad lines. */
export function parseHolidayLines(text: string): { holidays: { date: string; name: string }[]; bad: number[] } {
  const holidays: { date: string; name: string }[] = []
  const bad: number[] = []
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim()
    if (line === '') return
    const match = LINE.exec(line)
    const date = match?.[1]
    if (!match || !date || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) bad.push(i + 1)
    else holidays.push({ date, name: (match[2] as string).trim().slice(0, 150) })
  })
  return { holidays, bad }
}

/** Who may see the clock: staff who request leave (every signing-in role) and attendance managers. */
export const CLOCK_PERMISSIONS = ['leave.request', 'attendance.manage']

/** "Present · in 09:02 · out 17:30", or "Not clocked in today". */
export function todayText(t: AdminTranslate, today: AttendanceDay | null): string {
  if (!today?.clock_in_at) return today ? t(`hr.attendance.status.${today.status}`) : t('hr.clock.notIn')
  const parts = [t(`hr.attendance.status.${today.status}`), t('hr.clock.inAt', { time: hhmm(today.clock_in_at) })]
  if (today.clock_out_at) parts.push(t('hr.clock.outAt', { time: hhmm(today.clock_out_at) }))
  return parts.join(' · ')
}

/** HR3b: "Night 22:00–06:00 (next day)", "Day off", or "Usual 09:00–17:00". */
export function dutyText(t: AdminTranslate, duty: Duty): string {
  if (duty.kind === 'shift' && duty.shift) return `${duty.shift.name} ${duty.shift.starts_at}–${duty.shift.ends_at}${duty.shift.crosses_midnight ? ` (${t('hr.shifts.nextDay')})` : ''}`
  if (duty.kind === 'off') return t('hr.roster.off')
  return t('hr.sheet.usualHours', { from: duty.starts_at ?? '', to: duty.ends_at ?? '' })
}

export const STATUS_VARIANT: Record<EmployeeStatus, 'success' | 'warning' | 'outline' | 'destructive'> = { active: 'success', on_leave: 'warning', resigned: 'outline', terminated: 'destructive' }

/** The summary columns (keys of SummaryRow), in table / CSV order. */
export const SUMMARY_COLUMNS: [keyof SummaryRow, AdminMessageKey][] = [
  ['present', 'hr.summary.present'],
  ['late', 'hr.summary.late'],
  ['half_day', 'hr.summary.halfDay'],
  ['absent', 'hr.summary.absent'],
  ['leave_paid', 'hr.summary.paidLeave'],
  ['leave_unpaid', 'hr.summary.unpaidLeave'],
  ['holidays', 'hr.summary.holidays'],
  ['weekly_off', 'hr.summary.weeklyOff'],
  ['unmarked', 'hr.summary.unmarked'],
  ['worked_hours', 'hr.summary.workedHours'],
  ['overtime_hours', 'hr.summary.overtimeHours'],
  // HR3b: judged against the duty roster.
  ['late_minutes', 'hr.summary.lateMinutes'],
  ['early_leave', 'hr.summary.earlyLeave'],
]

const csvCell = (v: unknown) => {
  const s = String(v ?? '')
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
/** The month summary has no server export: the shown table as UTF-8 CSV (BOM, opens in Excel with Bangla intact). */
export function summaryCsv(rows: SummaryRow[], header: string[]): string {
  const lines = [header, ...rows.map((r) => [r.code, r.name, ...SUMMARY_COLUMNS.map(([key]) => r[key])])]
  return `\uFEFF${lines.map((line) => line.map(csvCell).join(',')).join('\r\n')}\r\n`
}

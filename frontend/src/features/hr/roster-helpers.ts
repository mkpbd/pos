import type { RosterCell, RosterCellInput, RosterGrid, Shift } from '@/features/hr/roster-api'

/** HR3a roster helpers (kept out of component files for fast refresh). Dates are YYYY-MM-DD. */

/** `date` plus `days` calendar days. */
export function addDaysIso(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** The Saturday starting the week of `date` (the Bangladesh working week runs Saturday – Friday). */
export function weekStart(date: string): string {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay() // 0 Sun … 6 Sat
  return addDaysIso(date, -((weekday + 1) % 7))
}

/** "M 09:00–17:00" (the end is the next morning for a night shift). */
export const shiftLabel = (s: Pick<Shift, 'code' | 'starts_at' | 'ends_at'>) => `${s.code} ${s.starts_at}–${s.ends_at}`

export const cellKey = (employeeId: string, date: string) => `${employeeId}|${date}`

/** A draft cell: a shift, a day off, or null = empty (usual hours from the HR settings). */
export type DraftCell = Pick<RosterCell, 'kind' | 'shift_id'> | null

/** The draft cells that differ from the saved grid, as roster cells to write (a note is kept). */
export function changedCells(grid: RosterGrid, draft: Record<string, DraftCell>): RosterCellInput[] {
  const out: RosterCellInput[] = []
  for (const [key, cell] of Object.entries(draft)) {
    const [employeeId = '', date = ''] = key.split('|')
    const saved = grid.rows.find((r) => r.employee.id === employeeId)?.cells[date] ?? null
    if ((saved?.kind ?? null) === (cell?.kind ?? null) && (saved?.shift_id ?? null) === (cell?.shift_id ?? null)) continue
    out.push({ employee_id: employeeId, date, kind: cell?.kind ?? null, shift_id: cell?.kind === 'shift' ? cell.shift_id : null })
  }
  return out
}

/** Employed on `date` (joined on or before it, not left before it). */
export const employedOn = (employee: { joined_on: string; left_on: string | null }, date: string) =>
  employee.joined_on <= date && (employee.left_on === null || employee.left_on >= date)

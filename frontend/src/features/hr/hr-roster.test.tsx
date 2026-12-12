import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { todayIso } from '@/features/hr/helpers'
import { addDaysIso, changedCells, weekStart } from '@/features/hr/roster-helpers'
import type { RosterGrid, Shift } from '@/features/hr/roster-api'
import { resetAdminLocale } from '@/i18n/runtime'
import { useSessionStore } from '@/stores/session-store'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { hrManager, paged, staffMember } from './test-data'

const toastSuccess = vi.hoisted(() => vi.fn())
const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: toastSuccess }) }
})

beforeEach(() => {
  localStorage.clear()
  toastSuccess.mockReset()
  toastError.mockReset()
  useSessionStore.setState({ activeBranchId: 'b-1' })
})
afterEach(() => resetAdminLocale())

const shift = (over: Partial<Shift> = {}): Shift => ({
  id: 's-m', branch_id: null, name: 'Morning', code: 'M', starts_at: '09:00', ends_at: '17:00', break_minutes: 60,
  work_minutes: 420, crosses_midnight: false, color: '#2563eb', is_active: true, ...over,
})
const night = shift({ id: 's-n', name: 'Night', code: 'N', starts_at: '22:00', ends_at: '06:00', break_minutes: 0, work_minutes: 480, crosses_midnight: true, color: null })

/** The week grid the API returns for `from` … `to`: Karim has the morning shift on the first day, Jamal is off on it. */
const grid = (from: string, to: string): RosterGrid => {
  const days = Array.from({ length: 7 }, (_, i) => addDaysIso(from, i)).filter((d) => d <= to)
  const employee = (id: string, code: string, name: string) => ({ id, code, name, name_bn: null, designation: 'Salesman', joined_on: '2026-01-01', left_on: null })
  return {
    branch_id: 'b-1', from, to,
    defaults: { work_starts_at: '09:00', work_hours_per_day: '8', weekly_off_days: [5] },
    days: days.map((date, i) => ({ date, day: i === 6 ? 'weekly_off' : null, holiday: null })),
    shifts: [shift(), night],
    rows: [
      { employee: employee('e-1', 'EMP-000001', 'Karim Mia'), cells: { [from]: { kind: 'shift', shift_id: 's-m', note: null } }, totals: { shift_days: 1, off_days: 0, hours: '7.00' } },
      { employee: employee('e-2', 'EMP-000002', 'Jamal Uddin'), cells: { [from]: { kind: 'off', shift_id: null, note: null } }, totals: { shift_days: 0, off_days: 1, hours: '0.00' } },
    ],
  }
}

const rosterApi = (extra: Record<string, unknown> = {}) => ({
  'GET /auth/me': ok(hrManager()),
  'GET /branches': paged([]),
  'GET /hr/roster': (_init: RequestInit, url: URL) => ok(grid(url.searchParams.get('from')!, url.searchParams.get('to')!)),
  ...extra,
})

describe('Roster helpers (HR3a)', () => {
  it('starts the week on Saturday and sends only the cells that changed', () => {
    expect(weekStart('2026-12-12')).toBe('2026-12-12') // a Saturday
    expect(weekStart('2026-12-18')).toBe('2026-12-12') // the Friday after
    expect(weekStart('2026-12-11')).toBe('2026-12-05')
    const g = grid('2026-12-12', '2026-12-18')
    expect(changedCells(g, {
      'e-1|2026-12-12': { kind: 'shift', shift_id: 's-m' }, // unchanged
      'e-2|2026-12-12': null, // off → usual hours (clears the entry)
      'e-1|2026-12-13': { kind: 'shift', shift_id: 's-n' },
    })).toEqual([
      { employee_id: 'e-2', date: '2026-12-12', kind: null, shift_id: null },
      { employee_id: 'e-1', date: '2026-12-13', kind: 'shift', shift_id: 's-n' },
    ])
  })
})

describe('Duty roster (HR3a)', () => {
  it('shows the week, saves only the changed cells, and copies last week forward', async () => {
    const user = userEvent.setup()
    const from = weekStart(todayIso())
    const saved: Record<string, unknown>[] = []
    const copied: Record<string, unknown>[] = []
    mockApi(rosterApi({
      'PUT /hr/roster': (init: RequestInit) => {
        saved.push(JSON.parse(String(init.body)))
        return ok(grid(from, addDaysIso(from, 6)), { changed: 1 })
      },
      'POST /hr/roster/copy': (init: RequestInit) => {
        copied.push(JSON.parse(String(init.body)))
        return ok({ created: 10, updated: 0, skipped: 2 })
      },
    }))
    renderRoutes(routes, '/hr/roster')

    const table = await screen.findByRole('table', { name: 'Duty roster' })
    expect(within(table).getByText('Karim Mia')).toBeInTheDocument()
    expect(within(table).getByText('1 shifts · 7.00 h')).toBeInTheDocument()
    expect(screen.getByText('Empty = usual hours from 09:00, 8 h')).toBeInTheDocument()
    expect(screen.getByText(/Night 22:00–06:00 \(next day\)/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save roster' })).toBeDisabled()

    // Karim's second day: usual hours → the night shift.
    const karimCells = within(table).getAllByRole('combobox', { name: /^Karim Mia on/ })
    expect(karimCells).toHaveLength(7)
    expect(karimCells[0]).toHaveTextContent('M 09:00–17:00')
    await user.click(karimCells[1]!)
    await user.click(await screen.findByRole('option', { name: 'N 22:00–06:00' }))
    expect(screen.getByRole('status')).toHaveTextContent('1 unsaved changes')

    await user.click(screen.getByRole('button', { name: 'Save roster' }))
    await waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]).toEqual({ branch_id: 'b-1', cells: [{ employee_id: 'e-1', date: addDaysIso(from, 1), kind: 'shift', shift_id: 's-n' }] })
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Roster saved (1 changes).'))

    await user.click(screen.getByRole('button', { name: 'Copy last week' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('combobox', { name: 'How many weeks' }))
    await user.click(await screen.findByRole('option', { name: '2 week(s)' }))
    await user.click(within(dialog).getByRole('button', { name: 'Copy last week' }))
    await waitFor(() => expect(copied).toHaveLength(1))
    expect(copied[0]).toEqual({
      branch_id: 'b-1', source_from: addDaysIso(from, -7), source_to: addDaysIso(from, -1),
      target_from: from, target_to: addDaysIso(from, 13), overwrite: false,
    })
    expect(toastSuccess).toHaveBeenCalledWith('Copied: 10 new, 0 replaced, 2 skipped.')
  })

  it('shows the roster read-only without attendance.manage', async () => {
    const viewer = hrManager()
    viewer.permissions = viewer.permissions.filter((p) => p !== 'attendance.manage')
    mockApi(rosterApi({ 'GET /auth/me': ok(viewer) }))
    renderRoutes(routes, '/hr/roster')

    const table = await screen.findByRole('table', { name: 'Duty roster' })
    expect(within(table).queryByRole('combobox')).not.toBeInTheDocument()
    expect(within(table).getByText('M')).toBeInTheDocument()
    expect(within(table).getByText('Off')).toBeInTheDocument()
    expect(screen.getByText('You can see the roster; changing it needs the attendance permission.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Copy last week' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save roster' })).not.toBeInTheDocument()
  })
})

describe('My roster (HR3a)', () => {
  it('shows a cashier their own duty and keeps the manager pages blocked', async () => {
    const today = todayIso()
    mockApi({
      'GET /auth/me': ok(staffMember()),
      'GET /branches': paged([]),
      'GET /hr/me/roster': ok({
        employee_id: 'e-1', from: today, to: addDaysIso(today, 13),
        defaults: { work_starts_at: '09:00', work_hours_per_day: '8', weekly_off_days: [5] },
        days: [
          { date: today, day: null, holiday: null, employed: true, kind: 'shift', shift: night, note: 'Cover for Jamal' },
          { date: addDaysIso(today, 1), day: null, holiday: null, employed: true, kind: 'off', shift: null, note: null },
          { date: addDaysIso(today, 2), day: null, holiday: null, employed: true, kind: null, shift: null, note: null },
        ],
      }),
    })
    const { router } = renderRoutes(routes, '/hr/my-roster')

    expect(await screen.findByText(/Night · 22:00–06:00/)).toBeInTheDocument()
    expect(screen.getByText('(next day)')).toBeInTheDocument()
    expect(screen.getByText('Cover for Jamal')).toBeInTheDocument()
    expect(screen.getByText('Day off')).toBeInTheDocument()
    expect(screen.getByText('Usual hours from 09:00 (8 h)')).toBeInTheDocument()
    const tabs = screen.getByRole('navigation', { name: 'HR sections' })
    expect(within(tabs).queryByRole('link', { name: 'Duty roster' })).not.toBeInTheDocument()
    expect(within(tabs).queryByRole('link', { name: 'Shifts' })).not.toBeInTheDocument()

    await router.navigate('/hr/roster')
    expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument()
  })

  it('explains when the account is not linked to an employee', async () => {
    mockApi({
      'GET /auth/me': ok(staffMember()),
      'GET /branches': paged([]),
      'GET /hr/me/roster': fail(422, 'NOT_LINKED_EMPLOYEE'),
    })
    renderRoutes(routes, '/hr/my-roster')
    expect(await screen.findByText('Your account is not linked to an employee, so there is no roster to show.')).toBeInTheDocument()
  })
})

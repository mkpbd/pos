import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { todayIso } from '@/features/hr/helpers'
import { resetAdminLocale } from '@/i18n/runtime'
import { useSessionStore } from '@/stores/session-store'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { hrManager, paged, sheet } from './test-data'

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

const night = { id: 's-n', code: 'N', name: 'Night', starts_at: '22:00', ends_at: '06:00', crosses_midnight: true, color: null }

/** Today's sheet: Karim on a night shift, clocked by the device, late and left early; Jamal on a rostered day off. */
function rosterSheet(date: string) {
  const base = sheet(date)
  const [karim, jamal, ...rest] = base.rows
  return {
    ...base,
    rows: [
      { ...karim, duty: { kind: 'shift', shift: night, starts_at: '22:00', ends_at: '06:00', work_minutes: 450 }, late_minutes: 20, early_minutes: 30, source: 'import' },
      { ...jamal, status: 'weekly_off', default_status: 'weekly_off', duty: { kind: 'off', shift: null, starts_at: null, ends_at: null, work_minutes: 480 } },
      ...rest,
    ],
  }
}

const importResult = (dryRun: boolean) => ({
  dry_run: dryRun, rows: 7, employees: 2, days: 3, created: 2, updated: 0, unchanged: 1,
  skipped: { future: 0, not_employed: 0, corrected: 0, leave: 0 }, unknown_ids: ['9'], bad_rows: [{ line: 8, reason: 'unreadable time "bad time"' }],
  preview: [
    { employee: { id: 'e-1', code: 'EMP-000001', name: 'Karim Mia' }, date: '2026-11-16', clock_in_at: '2026-11-16T15:55:00Z', clock_out_at: '2026-11-17T00:05:00Z', status: 'present', late_minutes: 0, early_minutes: 0, action: 'created', reason: null },
    { employee: { id: 'e-2', code: 'EMP-000002', name: 'Jamal Uddin' }, date: '2026-11-16', clock_in_at: '2026-11-16T03:20:00Z', clock_out_at: '2026-11-16T10:00:00Z', status: 'late', late_minutes: 20, early_minutes: 60, action: 'created', reason: null },
    { employee: { id: 'e-2', code: 'EMP-000002', name: 'Jamal Uddin' }, date: '2026-11-17', clock_in_at: '2026-11-17T03:00:00Z', clock_out_at: null, status: 'present', late_minutes: 0, early_minutes: 0, action: 'skipped', reason: 'corrected' },
  ],
})

describe('Attendance against the roster (HR3b)', () => {
  it('shows the duty, late and early minutes, asks a reason for changing device times, and imports punches after a check', async () => {
    const user = userEvent.setup()
    const saved: { rows: Record<string, unknown>[] }[] = []
    const imports: { dryRun: string | null; file: string | null }[] = []
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/attendance': (_init, url) => ok(rosterSheet(url.searchParams.get('date') ?? todayIso())),
      'PUT /hr/attendance': (init) => {
        const body = JSON.parse(String(init.body)) as { date: string; rows: Record<string, unknown>[] }
        saved.push(body)
        return ok(rosterSheet(body.date), { changed: body.rows.length })
      },
      'POST /hr/attendance/import': (init) => {
        const body = init.body as FormData
        imports.push({ dryRun: body.get('dry_run') as string | null, file: (body.get('file') as File | null)?.name ?? null })
        return ok(importResult(body.get('dry_run') === '1'))
      },
    })
    renderRoutes(routes, '/hr/attendance')

    const karim = await screen.findByTestId('sheet-row-EMP-000001')
    expect(within(karim).getByText('N')).toBeInTheDocument()
    expect(karim).toHaveTextContent('22:00–06:00 (next day)')
    expect(karim).toHaveTextContent('late 20 min')
    expect(karim).toHaveTextContent('left 30 min early')
    const jamal = screen.getByTestId('sheet-row-EMP-000002')
    expect(jamal).toHaveTextContent('Day off')
    expect(within(jamal).getByRole('combobox', { name: 'Status of Jamal Uddin' })).toHaveTextContent('Weekly off')
    expect(screen.getByTestId('sheet-row-EMP-000004')).toHaveTextContent('Usual 09:00–17:00')

    // A device-recorded time cannot be changed without a reason in the note.
    fireEvent.change(within(karim).getByLabelText('Clock-in time of Karim Mia'), { target: { value: '09:30' } })
    await user.click(screen.getByRole('button', { name: 'Save attendance' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Karim Mia: give the reason for changing the clock times in the note')
    expect(saved).toHaveLength(0)
    await user.type(within(karim).getByLabelText('Note for Karim Mia'), 'Device missed the punch')
    await user.click(screen.getByRole('button', { name: 'Save attendance' }))
    await waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]!.rows[0]).toMatchObject({ employee_id: 'e-1', note: 'Device missed the punch' })
    expect(saved[0]!.rows[0]!.clock_in_at).toBeDefined()

    // Import: check first (dry run, preview), then import.
    await user.click(screen.getByRole('button', { name: 'Import device punches' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Check the file' })).toBeDisabled()
    await user.upload(within(dialog).getByLabelText('CSV file'), new File(['No,Name,Time,State\n1,Karim,2026-11-16 21:55:00,C/In\n'], 'punches.csv', { type: 'text/csv' }))
    await user.click(within(dialog).getByRole('button', { name: 'Check the file' }))
    expect(await within(dialog).findByText('Checked: 3 days of 2 employees from 7 punches.')).toBeInTheDocument()
    expect(within(dialog).getByText('2 new, 0 changed, 1 unchanged, 0 skipped.')).toBeInTheDocument()
    expect(within(dialog).getByText('Not an employee of this branch: 9')).toBeInTheDocument()
    expect(within(dialog).getByText('Unreadable lines: 8 (unreadable time "bad time")')).toBeInTheDocument()
    const previewRows = within(dialog).getAllByRole('row')
    expect(previewRows).toHaveLength(4)
    expect(previewRows[2]).toHaveTextContent('late 20 min')
    expect(previewRows[2]).toHaveTextContent('left 60 min early')
    expect(previewRows[3]).toHaveTextContent('Skipped · corrected by hand')
    expect(imports).toEqual([{ dryRun: '1', file: 'punches.csv' }])

    await user.click(within(dialog).getByRole('button', { name: 'Import' }))
    await waitFor(() => expect(imports).toHaveLength(2))
    expect(imports[1]).toEqual({ dryRun: '0', file: 'punches.csv' })
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Imported: 2 new, 0 changed.'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('lists who was late, left early or absent with the days behind the counts', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/reports/late-absence': ok([
        {
          employee_id: 'e-2', code: 'EMP-000002', name: 'Jamal Uddin', late: 2, late_minutes: 35, early_leave: 1, early_minutes: 60, half_day: 0, absent: 1, unmarked: 3,
          days: [
            { date: '2026-11-16', status: 'late', shift: 'M', clock_in_at: '2026-11-16T03:20:00Z', clock_out_at: '2026-11-16T10:00:00Z', late_minutes: 20, early_minutes: 60 },
            { date: '2026-11-18', status: 'absent', shift: null, clock_in_at: null, clock_out_at: null, late_minutes: 0, early_minutes: 0 },
            { date: '2026-11-19', status: 'unmarked', shift: null, clock_in_at: null, clock_out_at: null, late_minutes: 0, early_minutes: 0 },
          ],
        },
      ]),
    })
    renderRoutes(routes, '/hr/attendance/late')

    const row = await screen.findByTestId('late-row-EMP-000002')
    expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual([expect.stringContaining('Jamal Uddin'), '2', '35', '1', '60', '0', '1', '3'])
    await user.click(within(row).getByRole('button', { name: 'Show the days of Jamal Uddin' }))
    const days = within(screen.getByRole('table', { name: 'Jamal Uddin' })).getAllByRole('row')
    expect(days).toHaveLength(4)
    expect(days[1]).toHaveTextContent('Late')
    expect(days[1]).toHaveTextContent('M')
    expect(days[1]).toHaveTextContent('late 20 min')
    expect(days[2]).toHaveTextContent('Absent')
    expect(days[3]).toHaveTextContent('Not marked')
    const tabs = screen.getByRole('navigation', { name: 'HR sections' })
    expect(within(tabs).getByRole('link', { name: 'Late & absence' })).toHaveAttribute('aria-current', 'page')
  })
})

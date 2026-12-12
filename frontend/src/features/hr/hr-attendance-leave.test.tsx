import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { ClockDialog } from '@/features/hr/components/clock'
import { calendarDays, hhmm, summaryCsv, todayIso } from '@/features/hr/helpers'
import { resetAdminLocale } from '@/i18n/runtime'
import { useSessionStore } from '@/stores/session-store'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { balances, hrManager, leaveRequest, leaveTypes, myClock, paged, sheet, staffMember } from './test-data'

const toastSuccess = vi.hoisted(() => vi.fn())
const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: toastSuccess, message: vi.fn() }) }
})

beforeEach(() => {
  localStorage.clear()
  toastSuccess.mockReset()
  toastError.mockReset()
  useSessionStore.setState({ activeBranchId: 'b-1' })
})
afterEach(() => resetAdminLocale())

const balanceError = fail(422, 'LEAVE_BALANCE_EXCEEDED', 'Only 2.0 day(s) of Casual leave left.', { balance: '2.0', requested: '3.0', leave_type_id: 'lt-1' })

function sheetApi(locale?: string, saved: unknown[] = []) {
  return mockApi({
    'GET /auth/me': ok(hrManager(locale)),
    'GET /branches': paged([]),
    'GET /hr/attendance': (_init, url) => ok(sheet(url.searchParams.get('date') ?? todayIso())),
    'PUT /hr/attendance': (init) => {
      const body = JSON.parse(String(init.body)) as { date: string; rows: unknown[] }
      saved.push(body)
      return ok(sheet(body.date), { changed: body.rows.length })
    },
  })
}

describe('Attendance sheet (HR1)', () => {
  it('marks by keyboard, marks all unmarked present, approves overtime, and saves only the changed rows', async () => {
    const user = userEvent.setup()
    const saved: { branch_id: string; date: string; rows: Record<string, unknown>[] }[] = []
    sheetApi(undefined, saved)
    renderRoutes(routes, '/hr/attendance')

    const jamal = await screen.findByRole('row', { name: 'Jamal Uddin' })
    // Karim clocked in at the till: his times show; the suggested overtime can be approved in one click.
    expect(screen.getByRole('textbox', { name: 'Note for Karim Mia' })).toBeInTheDocument()
    expect(screen.getByLabelText('Clock-in time of Karim Mia')).toHaveValue(hhmm(`${todayIso()}T03:00:00Z`))
    // Salma's approved leave is shown as such and cannot be changed here.
    const salma = screen.getByRole('row', { name: 'Salma Begum' })
    expect(within(salma).getByText('On leave')).toBeInTheDocument()
    expect(within(salma).getByText('by default, not saved yet')).toBeInTheDocument()

    act(() => jamal.focus())
    await user.keyboard('a')
    expect(within(jamal).getByRole('combobox', { name: 'Status of Jamal Uddin' })).toHaveTextContent('Absent')
    expect(salma).toHaveFocus()
    await user.keyboard('p')
    expect(within(salma).getByText('On leave')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Mark all unmarked present' }))
    expect(screen.getByRole('combobox', { name: 'Status of Rina Akter' })).toHaveTextContent('Present')
    await user.click(screen.getByRole('button', { name: 'Suggested: 120' }))
    expect(screen.getByText('3 unsaved changes')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Save attendance' }))
    await waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]).toEqual({
      branch_id: 'b-1',
      date: todayIso(),
      rows: [
        // Times unchanged: not sent, so the exact clock times stay.
        { employee_id: 'e-1', status: 'present', note: null, overtime_minutes: 120 },
        { employee_id: 'e-2', status: 'absent', note: null, overtime_minutes: 0 },
        { employee_id: 'e-4', status: 'present', note: null, overtime_minutes: 0 },
      ],
    })
    expect(toastSuccess).toHaveBeenCalledWith('3 rows saved.')
  })

  it('sends a typed clock time as an instant of that day and shows a row error by name', async () => {
    const user = userEvent.setup()
    const saved: { rows: Record<string, unknown>[] }[] = []
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/attendance': (_init, url) => ok(sheet(url.searchParams.get('date') ?? todayIso())),
      'PUT /hr/attendance': (init) => {
        saved.push(JSON.parse(String(init.body)))
        return fail(422, 'VALIDATION_FAILED', 'The given data was invalid.', { 'rows.0.clock_out_at': ['The clock-out time must be after the clock-in time.'] })
      },
    })
    renderRoutes(routes, '/hr/attendance')

    const out = await screen.findByLabelText('Clock-out time of Jamal Uddin')
    fireEvent.change(out, { target: { value: '18:30' } })
    await user.click(screen.getByRole('combobox', { name: 'Status of Jamal Uddin' }))
    await user.click(await screen.findByRole('option', { name: 'Late' }))
    await user.click(screen.getByRole('button', { name: 'Save attendance' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Jamal Uddin: The clock-out time must be after the clock-in time.')
    expect(saved[0]!.rows[0]).toEqual({ employee_id: 'e-2', status: 'late', note: null, overtime_minutes: 0, clock_out_at: new Date(`${todayIso()}T18:30:00`).toISOString() })
  })

  it('reads in Bangla (BN1 pattern): headings, statuses, actions; names stay as entered', async () => {
    sheetApi('bn')
    renderRoutes(routes, '/hr/attendance')

    expect(await screen.findByRole('heading', { name: 'হাজিরা' })).toBeInTheDocument()
    expect(await screen.findByRole('combobox', { name: 'Karim Mia-এর হাজিরা' })).toHaveTextContent('উপস্থিত')
    expect(within(screen.getByRole('row', { name: 'Salma Begum' })).getByText('ছুটিতে')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Jamal Uddin-এর হাজিরা' })).toHaveTextContent('হাজিরা দেওয়া হয়নি')
    expect(screen.getByRole('button', { name: 'বাকি সবাইকে উপস্থিত দিন' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'হাজিরা সেভ করুন' })).toBeDisabled()
    expect(screen.getByRole('columnheader', { name: 'ওভারটাইম (মিনিট)' })).toBeInTheDocument()
  })
})

describe('Month summary (HR1)', () => {
  const row = {
    employee_id: 'e-1', code: 'EMP-000001', name: 'Karim Mia', days_in_month: 30, employment_days: 30, present: 20, late: 2, half_day: 1, absent: 1,
    leave_paid: '1.5', leave_unpaid: '0.0', holidays: 1, weekly_off: 4, unmarked: 0, worked_minutes: 12000, worked_hours: '200.00', overtime_minutes: 90, overtime_hours: '1.50',
    late_minutes: 35, early_leave: 1, early_minutes: 20,
  }

  it('shows the counts per employee for the chosen month', async () => {
    const months: string[] = []
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/attendance/summary': (_init, url) => {
        months.push(`${url.searchParams.get('branch_id')} ${url.searchParams.get('month')}`)
        return ok([row])
      },
    })
    renderRoutes(routes, '/hr/attendance/summary')

    const tr = await screen.findByRole('row', { name: /Karim Mia/ })
    expect(tr).toHaveTextContent('200.00')
    expect(tr).toHaveTextContent('1.50')
    expect(months).toEqual([`b-1 ${todayIso().slice(0, 7)}`])
    expect(screen.getByRole('button', { name: 'Download CSV' })).toBeEnabled()
  })

  it('builds the CSV with a BOM and quoted cells', () => {
    const csv = summaryCsv([{ ...row, name: 'Mia, Karim' }], ['Code', 'Employee', ...Array.from({ length: 13 }, (_, i) => `c${i}`)])
    expect(csv.startsWith('﻿Code,Employee,c0')).toBe(true)
    expect(csv).toContain('EMP-000001,"Mia, Karim",20,2,1,1,1.5,0.0,1,4,0,200.00,1.50,35,1')
  })
})

function leaveApi(locale: string | undefined, onPost: (body: unknown) => ReturnType<typeof ok>) {
  return mockApi({
    'GET /auth/me': ok(staffMember(locale)),
    'GET /branches': paged([]),
    'GET /hr/me': ok(myClock()),
    'GET /hr/employees/e-1/leave-balances': ok(balances),
    'GET /hr/leave-requests': paged([leaveRequest({ employee: { id: 'e-1', code: 'EMP-000001', name: 'Karim Mia', branch_id: 'b-1' }, status: 'approved', decided_by: { id: 'u-1', name: 'Rahim Uddin' } })]),
    'GET /hr/leave-types': ok(leaveTypes),
    'POST /hr/leave-requests': (init) => onPost(JSON.parse(String(init.body))),
  })
}

async function fillLeaveForm(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, typeName: string) {
  await user.click(within(dialog).getByRole('combobox', { name: typeName }))
  await user.click(await screen.findByRole('option', { name: 'Casual leave' }))
  fireEvent.change(within(dialog).getByLabelText(/^(From|শুরু)$/), { target: { value: '2026-12-06' } })
  fireEvent.change(within(dialog).getByLabelText(/^(To|শেষ)$/), { target: { value: '2026-12-08' } })
}

describe('Leave (HR1)', () => {
  it('counts calendar days', () => {
    expect(calendarDays('2026-12-06', '2026-12-08')).toBe(3)
    expect(calendarDays('2026-12-08', '2026-12-06')).toBe(0)
  })

  it('shows my balances and requests, sends a request, and shows the balance-exceeded refusal', async () => {
    const user = userEvent.setup()
    const posted: unknown[] = []
    leaveApi(undefined, (body) => {
      posted.push(body)
      return balanceError
    })
    renderRoutes(routes, '/hr/leave')

    const table = await screen.findByRole('table', { name: /^Leave balance/ })
    expect(within(table).getByRole('row', { name: /Casual leave/ })).toHaveTextContent('2.0')
    expect(within(table).getByRole('row', { name: /Unpaid leave/ })).toHaveTextContent('No limit')
    expect(screen.getByText('by Rahim Uddin')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Request leave' }))
    const dialog = await screen.findByRole('dialog', { name: 'Request leave' })
    expect(within(dialog).getByText(/working days are worked out when you send/)).toBeInTheDocument()
    await fillLeaveForm(user, dialog, 'Leave type')
    expect(within(dialog).getByTestId('leave-day-count')).toHaveTextContent('3 calendar days selected.')
    await user.type(within(dialog).getByLabelText('Reason'), 'Wedding')
    await user.click(within(dialog).getByRole('button', { name: 'Send request' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Only 2.0 day(s) of Casual leave left.')
    // Own request: no employee_id (the server uses the caller's linked employee).
    expect(posted).toEqual([{ leave_type_id: 'lt-1', starts_on: '2026-12-06', ends_on: '2026-12-08', half_day: false, reason: 'Wedding' }])
  })

  it('shows the leave form and the balance-exceeded refusal in Bangla', async () => {
    const user = userEvent.setup()
    leaveApi('bn', () => balanceError)
    renderRoutes(routes, '/hr/leave')

    expect(await screen.findByRole('heading', { name: 'আমার ছুটি' })).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'ছুটির আবেদন' }))
    const dialog = await screen.findByRole('dialog', { name: 'ছুটির আবেদন' })
    await fillLeaveForm(user, dialog, 'ছুটির ধরন')
    expect(within(dialog).getByTestId('leave-day-count')).toHaveTextContent('ক্যালেন্ডারের 3 দিন বাছাই করা হয়েছে।')
    expect(within(dialog).getByLabelText('অর্ধদিবস')).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: 'আবেদন পাঠান' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('যথেষ্ট ছুটি বাকি নেই: আছে 2.0 দিন, চাওয়া হয়েছে 3.0 দিন।')
  })

  it('approves a pending request with a note', async () => {
    const user = userEvent.setup()
    const decided: { url: string; body: unknown }[] = []
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/leave-types': ok(leaveTypes),
      'GET /hr/leave-requests': (_init, url) => paged(url.searchParams.get('status') === 'pending' ? [leaveRequest()] : []),
      'POST /hr/leave-requests/lr-9/approve': (init) => {
        decided.push({ url: 'approve', body: JSON.parse(String(init.body)) })
        return ok(leaveRequest({ status: 'approved' }))
      },
    })
    renderRoutes(routes, '/hr/leave/requests')

    await user.click(await screen.findByRole('button', { name: 'Approve leave of Jamal Uddin' }))
    const dialog = await screen.findByRole('dialog', { name: 'Approve leave of Jamal Uddin?' })
    await user.type(within(dialog).getByLabelText('Note'), 'Enjoy')
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }))

    await waitFor(() => expect(decided).toEqual([{ url: 'approve', body: { note: 'Enjoy' } }]))
    expect(toastSuccess).toHaveBeenCalledWith('Leave approved.')
  })
})

describe('Clock in / out (HR1)', () => {
  it('clocks in from the user menu, showing today’s status', async () => {
    const user = userEvent.setup()
    const clocked: unknown[] = []
    let today: Record<string, unknown> | null = null
    mockApi({
      'GET /auth/me': ok(staffMember()),
      'GET /branches': paged([]),
      'GET /hr/me': () => ok(myClock(today)),
      'POST /hr/attendance/clock': (init) => {
        clocked.push(JSON.parse(String(init.body)))
        today = { id: 'a-1', employee_id: 'e-1', branch_id: 'b-1', date: '2026-12-01', status: 'late', clock_in_at: '2026-12-01T03:20:00Z', clock_out_at: null, worked_minutes: null, suggested_overtime_minutes: 0, overtime_minutes: 0, source: 'clock' }
        return ok(today)
      },
      'GET /hr/employees/e-1/leave-balances': ok(balances),
      'GET /hr/leave-requests': paged([]),
    })
    renderRoutes(routes, '/hr/leave')

    await user.click(await screen.findByRole('button', { name: 'Account menu' }))
    expect(await screen.findByText('Not clocked in today')).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: 'Clock in' }))

    await waitFor(() => expect(clocked).toEqual([{ action: 'in' }]))
    expect(toastSuccess).toHaveBeenCalledWith(`Karim Mia clocked in at ${hhmm('2026-12-01T03:20:00Z')}.`)
    await user.click(screen.getByRole('button', { name: 'Account menu' }))
    expect(await screen.findByText(`Late · in ${hhmm('2026-12-01T03:20:00Z')}`)).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Clock out' })).toBeInTheDocument()
  })

  it('shows the till’s Clock in / out entry only to staff who may use it', async () => {
    const { TillMenu } = await import('@/features/pos/components/till-menu')
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(staffMember()) })
    renderRoutes([{ path: '/', element: <TillMenu storeId={null} sessionReady={false} shop={null} /> }])

    await user.click(await screen.findByRole('button', { name: /Till/ }))
    expect(await screen.findByRole('menuitem', { name: 'Clock in / out' })).toBeInTheDocument()
  })

  it('clocks a colleague in at the till with their PIN, and shows a wrong PIN', async () => {
    const user = userEvent.setup()
    const clocked: unknown[] = []
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /hr/me': ok(myClock({ id: 'a-1', employee_id: 'e-1', branch_id: 'b-1', date: '2026-12-01', status: 'present', clock_in_at: '2026-12-01T03:00:00Z', clock_out_at: null, worked_minutes: null, suggested_overtime_minutes: 0, overtime_minutes: 0, source: 'clock' })),
      'GET /hr/attendance': ok(sheet('2026-12-01')),
      'POST /hr/attendance/clock': (init) => {
        const body = JSON.parse(String(init.body)) as { pin: string }
        clocked.push(body)
        return body.pin === '1234'
          ? ok({ id: 'a-2', employee_id: 'e-2', branch_id: 'b-1', date: '2026-12-01', status: 'present', clock_in_at: '2026-12-01T03:05:00Z', clock_out_at: null, worked_minutes: null, suggested_overtime_minutes: 0, overtime_minutes: 0, source: 'clock' })
          : fail(422, 'PIN_INVALID', 'Wrong PIN.', { attempts_left: 2 })
      },
    })
    const onClose = vi.fn()
    renderRoutes([{ path: '/', element: <ClockDialog onClose={onClose} /> }])

    const dialog = await screen.findByRole('dialog', { name: 'Clock in / out' })
    // Already in: only Clock out is offered for me.
    expect(await within(dialog).findByRole('button', { name: 'Clock in' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Clock out' })).toBeEnabled()

    await user.click(within(dialog).getByRole('combobox', { name: 'Employee' }))
    await user.click(await screen.findByRole('option', { name: 'Jamal Uddin' }))
    await user.keyboard('9999{Enter}')
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Wrong PIN.'))
    await user.keyboard('1234{Enter}')

    await waitFor(() => expect(clocked).toEqual([{ action: 'in', employee_id: 'e-2', pin: '9999' }, { action: 'in', employee_id: 'e-2', pin: '1234' }]))
    expect(toastSuccess).toHaveBeenCalledWith(`Jamal Uddin clocked in at ${hhmm('2026-12-01T03:05:00Z')}.`)
    expect(onClose).toHaveBeenCalled()
  })
})

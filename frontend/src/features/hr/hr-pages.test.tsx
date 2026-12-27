import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { HR_TABS } from '@/features/hr/sections'
import { parseHolidayLines } from '@/features/hr/helpers'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { translate } from '@/i18n/use-i18n'
import { useSessionStore } from '@/stores/session-store'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { employeeDetail, employeeRow, hrManager, paged, staffMember } from './test-data'

const toastSuccess = vi.hoisted(() => vi.fn())
const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: toastSuccess, message: vi.fn() }) }
})

const BENGALI = /[ঀ-৿]/

beforeEach(() => {
  localStorage.clear()
  toastSuccess.mockReset()
  toastError.mockReset()
  useSessionStore.setState({ activeBranchId: 'b-1' })
})
afterEach(() => resetAdminLocale())

describe('HR navigation and permissions (HR1)', () => {
  it('shows staff who only request leave the HR entry with My leave (and, HR2, My payslips) alone', async () => {
    mockApi({
      'GET /auth/me': ok(staffMember()),
      'GET /branches': paged([]),
      'GET /hr/me': ok({ employee: null, date: '2026-12-01', today: null }),
    })
    const { router } = renderRoutes(routes, '/hr')

    await waitFor(() => expect(router.state.location.pathname).toBe('/hr/leave'))
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'HR' })).toBeInTheDocument()
    const tabs = await screen.findByRole('navigation', { name: 'HR sections' })
    expect(within(tabs).getAllByRole('link').map((l) => l.textContent)).toEqual(['My leave', 'My payslips', 'My roster'])
    expect(await screen.findByText(/not linked to an employee/)).toBeInTheDocument()
  })

  it('hides HR from users without any HR permission and blocks the pages', async () => {
    mockApi({ 'GET /auth/me': ok(staffMember()), 'GET /branches': paged([]) })
    renderRoutes(routes, '/hr/employees')
    expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument()
  })

  it('names every HR tab in Bangla', async () => {
    await setAdminLocale('bn')
    expect(HR_TABS.map((tab) => translate(tab.label)).filter((label) => !BENGALI.test(label))).toEqual([])
    expect(translate('nav.hr')).toBe('এইচআর')
  })
})

describe('Employees (HR1)', () => {
  it('lists employees with filters sent to the API and the export wired', async () => {
    const user = userEvent.setup()
    const queries: Record<string, string>[] = []
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/departments': ok([{ id: 'd-1', name: 'Sales', employees: 1 }]),
      'GET /hr/designations': ok([{ id: 'g-1', name: 'Salesman', employees: 1 }]),
      'GET /hr/employees': (_init, url) => {
        queries.push(Object.fromEntries(url.searchParams))
        return paged([employeeRow])
      },
    })
    renderRoutes(routes, '/hr/employees')

    expect(await screen.findByRole('link', { name: 'Karim Mia' })).toHaveAttribute('href', '/hr/employees/e-1')
    expect(screen.getByRole('button', { name: 'Export' })).toHaveAttribute('data-export-list', 'employees')
    expect(queries[0]).toMatchObject({ status: 'active', page: '1' })

    await user.click(screen.getByRole('combobox', { name: 'Filter by department' }))
    await user.click(await screen.findByRole('option', { name: 'Sales' }))
    await user.type(screen.getByRole('textbox', { name: 'Search employees' }), 'Karim')
    await waitFor(() => expect(queries.at(-1)).toMatchObject({ department_id: 'd-1', search: 'Karim', status: 'active' }))
  })

  it('creates an employee: client checks mirror the backend, then the payload', async () => {
    const user = userEvent.setup()
    const posted: Record<string, unknown>[] = []
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/departments': ok([]),
      'GET /hr/designations': ok([]),
      'GET /hr/employees': paged([]),
      'POST /hr/employees': (init) => {
        posted.push(JSON.parse(String(init.body)))
        return { status: 201, body: { success: true, data: employeeDetail({ id: 'e-5', name: 'Nasima Khatun', numbers_masked: false }), meta: { request_id: 't' } } }
      },
      'GET /hr/employees/e-5': ok(employeeDetail({ id: 'e-5', name: 'Nasima Khatun', numbers_masked: false })),
      'GET /hr/leave-requests': paged([]),
      'GET /hr/employees/e-5/leave-balances': ok({ employee_id: 'e-5', year: 2026, balances: [] }),
    })
    const { router } = renderRoutes(routes, '/hr/employees')

    await user.click(await screen.findByRole('button', { name: 'New employee' }))
    const dialog = await screen.findByRole('dialog', { name: 'New employee' })
    await user.type(within(dialog).getByLabelText('Name'), 'Nasima Khatun')
    await user.type(within(dialog).getByLabelText('Phone'), '017-1100 0005')
    await user.type(within(dialog).getByLabelText('NID number'), '123')
    await user.click(within(dialog).getByRole('combobox', { name: 'Salary paid by' }))
    await user.click(await screen.findByRole('option', { name: 'Mobile wallet (bKash / Nagad)' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    expect(await within(dialog).findByText('An NID number has 10 to 17 digits.')).toBeInTheDocument()
    expect(within(dialog).getByText('Required for this payment method.')).toBeInTheDocument()
    expect(posted).toEqual([])

    await user.clear(within(dialog).getByLabelText('NID number'))
    await user.type(within(dialog).getByLabelText('NID number'), '1990123456789')
    await user.type(within(dialog).getByLabelText('bKash / Nagad number'), '01711000005')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/hr/employees/e-5'))
    expect(posted[0]).toMatchObject({
      branch_id: 'b-1', name: 'Nasima Khatun', phone: '017-1100 0005', nid: '1990123456789', payment_method: 'mobile',
      mobile_wallet: '01711000005', employment_type: 'permanent', status: 'active', user_id: null, department_id: null,
    })
  })

  it('shows the profile with masked numbers, and records leaving the company', async () => {
    const user = userEvent.setup()
    const left: unknown[] = []
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/employees/e-1': ok(employeeDetail()),
      'GET /hr/departments': ok([]),
      'GET /hr/designations': ok([]),
      'GET /hr/leave-requests': paged([]),
      'GET /hr/employees/e-1/leave-balances': ok({ employee_id: 'e-1', year: 2026, balances: [] }),
      'POST /hr/employees/e-1/leave-company': (init) => {
        left.push(JSON.parse(String(init.body)))
        return ok(employeeDetail({ status: 'resigned', left_on: '2026-12-01', leaving_reason: 'Moved abroad' }))
      },
    })
    renderRoutes(routes, '/hr/employees/e-1')

    expect(await screen.findByRole('heading', { name: 'Karim Mia' })).toBeInTheDocument()
    expect(screen.getByText('••••6789')).toBeInTheDocument()
    expect(screen.getByText(/partly hidden/)).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Attendance' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Leave company' }))
    const dialog = await screen.findByRole('dialog', { name: 'Karim Mia leaves the company' })
    await user.click(within(dialog).getByRole('button', { name: 'Record leaving' }))
    expect(await within(dialog).findByText('Required.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Reason'), 'Moved abroad')
    await user.click(within(dialog).getByRole('button', { name: 'Record leaving' }))

    await waitFor(() => expect(left).toHaveLength(1))
    expect(left[0]).toMatchObject({ status: 'resigned', reason: 'Moved abroad' })
    expect(toastSuccess).toHaveBeenCalledWith('Karim Mia has left the company.')
  })

  it('adds a department inline and shows an in-use refusal', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/departments': ok([{ id: 'd-1', name: 'Sales', employees: 3 }]),
      'GET /hr/designations': ok([]),
      'GET /hr/employees': paged([]),
      'POST /hr/departments': { status: 201, body: { success: true, data: { id: 'd-2', name: 'Store' }, meta: { request_id: 't' } } },
      'DELETE /hr/departments/d-1': fail(422, 'IN_USE', 'This department is still in use and cannot be deleted. Deactivate it instead.'),
    })
    renderRoutes(routes, '/hr/employees')

    await user.click(await screen.findByRole('button', { name: 'Departments' }))
    const dialog = await screen.findByRole('dialog', { name: 'Departments' })
    expect(await within(dialog).findByText('3 employees')).toBeInTheDocument()
    await user.type(within(dialog).getByRole('textbox', { name: 'New name' }), 'Store')
    await user.click(within(dialog).getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Store saved.'))
    await user.click(within(dialog).getByRole('button', { name: 'Delete Sales' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(expect.stringContaining('still in use')))
  })
})

describe('Holidays and HR settings (HR1)', () => {
  it('parses pasted holiday lines', () => {
    expect(parseHolidayLines('2027-02-21 Shaheed Dibosh\n\n2027-13-01 Bad\nnope')).toEqual({ holidays: [{ date: '2027-02-21', name: 'Shaheed Dibosh' }], bad: [3, 4] })
  })

  it('bulk adds holidays for every branch and reports the skipped ones', async () => {
    const user = userEvent.setup()
    const sent: unknown[] = []
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/holidays': ok([{ id: 'h-1', date: `${new Date().getFullYear()}-12-16`, name: 'Victory Day', branch_id: null }]),
      'POST /hr/holidays/bulk': (init) => {
        sent.push(JSON.parse(String(init.body)))
        return { status: 201, body: { success: true, data: { created: [{ id: 'h-2', date: '2027-02-21', name: 'Shaheed Dibosh', branch_id: null }], skipped: 1 }, meta: { request_id: 't' } } }
      },
    })
    renderRoutes(routes, '/hr/holidays')

    expect(await screen.findByText('Victory Day')).toBeInTheDocument()
    expect(screen.getByText('All branches')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add many' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add many' })
    await user.type(within(dialog).getByLabelText('Holidays'), '2027-02-21 Shaheed Dibosh{Enter}2027-12-16 Victory Day')
    await user.click(within(dialog).getByRole('button', { name: 'Add' }))

    await waitFor(() => expect(sent).toEqual([{ holidays: [{ date: '2027-02-21', name: 'Shaheed Dibosh', branch_id: null }, { date: '2027-12-16', name: 'Victory Day', branch_id: null }] }]))
    expect(toastSuccess).toHaveBeenCalledWith('Added 1; 1 already in the calendar.')
  })

  it('saves weekly off days and work rules', async () => {
    const user = userEvent.setup()
    const saved: unknown[] = []
    const settings = {
      weekly_off_days: [5], work_starts_at: '09:00', work_hours_per_day: '8.00', late_after_minutes: 15, half_day_after_minutes: 240, earned_leave_days_per: 18,
      branches: [{ id: 'b-1', name: 'Main Branch', weekly_off_days: null }],
    }
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/settings': ok(settings),
      'GET /hr/leave-types': ok([]),
      'PUT /hr/settings': (init) => {
        saved.push(JSON.parse(String(init.body)))
        return ok({ ...settings, weekly_off_days: [5, 6] })
      },
    })
    renderRoutes(routes, '/hr/settings')

    // The first Sat is the organization's; the branch rows follow it until given their own days.
    await user.click((await screen.findAllByRole('checkbox', { name: 'Sat' }))[0]!)
    const late = screen.getByLabelText('Late after (minutes of grace)')
    await user.clear(late)
    await user.type(late, '900')
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(await screen.findByText('A whole number from 0 to 600.')).toBeInTheDocument()
    await user.clear(late)
    await user.type(late, '10')
    await user.click(screen.getByRole('button', { name: 'Save settings' }))

    await waitFor(() => expect(saved).toEqual([{ weekly_off_days: [5, 6], work_starts_at: '09:00', work_hours_per_day: '8.00', late_after_minutes: 10, half_day_after_minutes: 240, earned_leave_days_per: 18 }]))
  })

  it('adds a leave type, and says at each input and switch what the server refuses', async () => {
    const user = userEvent.setup()
    const sent: unknown[] = []
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/settings': ok({ weekly_off_days: [5], work_starts_at: '09:00', work_hours_per_day: '8.00', late_after_minutes: 15, half_day_after_minutes: 240, earned_leave_days_per: 18, branches: [] }),
      'GET /hr/leave-types': ok([]),
      'POST /hr/leave-types': (init) => {
        sent.push(JSON.parse(String(init.body)))
        return sent.length === 1 ? fail(422, 'VALIDATION_FAILED', 'The given data was invalid.', { code: ['This code is taken.'], requires_document: ['Not for this type.'] }) : ok({ id: 'lt-1', name: 'Sick leave' })
      },
    })
    renderRoutes(routes, '/hr/settings')
    await user.click(await screen.findByRole('button', { name: 'New leave type' }))
    const box = await screen.findByRole('dialog', { name: 'New leave type' })
    await user.type(await within(box).findByRole('textbox', { name: 'Name' }), 'Sick leave')
    await user.type(within(box).getByRole('textbox', { name: 'Code' }), 'SL')
    await user.click(within(box).getByRole('button', { name: 'Save' }))
    expect(await within(box).findByText('Not for this type.')).toBeInTheDocument()
    expect(within(box).getByRole('textbox', { name: 'Code' })).toHaveAccessibleDescription('This code is taken.')
    await user.click(within(box).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const input = { name: 'Sick leave', code: 'SL', paid: true, days_per_year: null, accrual: 'fixed', carry_forward_max: null, requires_document: false, is_active: true }
    expect(sent).toEqual([input, input])
  })
})

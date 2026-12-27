import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { resetAdminLocale } from '@/i18n/runtime'
import { useSessionStore } from '@/stores/session-store'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { accountant, advance, payrollAdmin, payrollSettings, run, runDetail, salary } from './payroll-test-data'
import { employeeDetail, employeeRow, hrManager, HR_MANAGER_PERMISSIONS, paged, staffMember } from './test-data'

const toastSuccess = vi.hoisted(() => vi.fn())
const toastError = vi.hoisted(() => vi.fn())
const toastMessage = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: toastSuccess, message: toastMessage }) }
})

beforeEach(() => {
  localStorage.clear()
  toastSuccess.mockReset()
  toastError.mockReset()
  toastMessage.mockReset()
  useSessionStore.setState({ activeBranchId: 'b-1' })
})
afterEach(() => resetAdminLocale())

const profileApi = (me: ReturnType<typeof payrollAdmin>, extra: Record<string, unknown> = {}) => ({
  'GET /auth/me': ok(me),
  'GET /branches': paged([]),
  'GET /hr/employees/e-1': ok(employeeDetail(me.permissions.includes('payroll.view') ? { gross_salary: '25000.00' } : {})),
  'GET /hr/departments': ok([]),
  'GET /hr/designations': ok([]),
  'GET /hr/leave-requests': paged([]),
  'GET /hr/employees/e-1/leave-balances': ok({ employee_id: 'e-1', year: 2026, balances: [] }),
  'GET /hr/attendance/summary': ok([]),
  'GET /hr/reports/attendance-sheet': ok({ month: '2026-12', dates: [], legend: {}, employees: [] }),
  'GET /hr/employees/e-1/salary': ok(salary),
  ...extra,
})

describe('Payroll visibility (HR2)', () => {
  it('shows a Branch Manager no payroll: no tabs, no salary tab or column, and the pages are blocked', async () => {
    const user = userEvent.setup()
    mockApi({ ...profileApi(hrManager()), 'GET /hr/employees': paged([employeeRow]) })
    const { router } = renderRoutes(routes, '/hr/employees')

    expect(await screen.findByRole('link', { name: 'Karim Mia' })).toBeInTheDocument()
    const tabs = screen.getByRole('navigation', { name: 'HR sections' })
    expect(within(tabs).queryByRole('link', { name: 'Payroll' })).not.toBeInTheDocument()
    expect(within(tabs).queryByRole('link', { name: 'Advances' })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Gross salary' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Karim Mia' }))
    expect(await screen.findByRole('tab', { name: 'Details' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Salary' })).not.toBeInTheDocument()
    expect(screen.queryByText('Gross salary')).not.toBeInTheDocument()

    await router.navigate('/hr/payroll')
    expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument()
  })

  it('gives the Accountant the HR entry with Payroll and Advances (and their own payslips) only', async () => {
    mockApi({ 'GET /auth/me': ok(accountant()), 'GET /branches': paged([]), 'GET /hr/payroll-runs': paged([]) })
    const { router } = renderRoutes(routes, '/hr')

    await waitFor(() => expect(router.state.location.pathname).toBe('/hr/payroll'))
    const tabs = await screen.findByRole('navigation', { name: 'HR sections' })
    expect(within(tabs).getAllByRole('link').map((l) => l.textContent)).toEqual(['Payroll', 'Advances', 'Commission', 'My payslips', 'My roster'])
    expect(await screen.findByText('No payroll runs yet.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New run' })).not.toBeInTheDocument()
  })
})

describe('Salary structure (HR2)', () => {
  it('shows the gross on the list and profile, the current salary and history, and adds a new one with the gross worked out live', async () => {
    const user = userEvent.setup()
    const posted: Record<string, unknown>[] = []
    mockApi({
      ...profileApi(payrollAdmin()),
      'POST /hr/employees/e-1/salary': (init) => {
        posted.push(JSON.parse(String(init.body)))
        return { status: 201, body: { success: true, data: salary.current, meta: { request_id: 't' } } }
      },
    })
    renderRoutes(routes, '/hr/employees/e-1')

    expect(await screen.findByText('BDT 25,000.00')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Salary' }))
    expect(await screen.findByRole('heading', { name: /Salary from/ })).toBeInTheDocument()
    expect(screen.getAllByRole('row')).toHaveLength(3)
    expect(screen.getByText('Yearly increment')).toBeInTheDocument()
    expect(screen.getByText(/Salary is approved up to .*; a new salary must start after it\./)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'New salary from a date' }))
    const dialog = await screen.findByRole('dialog', { name: 'New salary from a date' })
    const basic = within(dialog).getByLabelText('Basic')
    await user.clear(basic)
    await user.type(basic, '16000')
    expect(within(dialog).getByRole('status', { name: 'Gross salary' })).toHaveTextContent('BDT 26,000.00')
    await user.clear(within(dialog).getByLabelText('House rent'))
    await user.type(within(dialog).getByLabelText('House rent'), '8000.5')
    expect(within(dialog).getByRole('status', { name: 'Gross salary' })).toHaveTextContent('BDT 26,500.50')
    await user.type(within(dialog).getByLabelText('Medical allowance'), 'x')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('Enter an amount of 0 or more, with up to 2 decimals.')).toBeInTheDocument()
    expect(posted).toEqual([])

    await user.clear(within(dialog).getByLabelText('Medical allowance'))
    await user.type(within(dialog).getByLabelText('Medical allowance'), '1500')
    const from = within(dialog).getByLabelText('Effective from')
    await user.clear(from)
    await user.type(from, '2027-01-01')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Salary saved.'))
    expect(posted[0]).toEqual({
      effective_from: '2027-01-01', basic: '16000', house_rent: '8000.5', medical: '1500', conveyance: '1000.00', other_allowance: '0.00',
      tds_monthly: '0.00', pf_enabled: true, notes: null,
    })
  })

  it('shows a locked month refusal and the salary form in Bangla', async () => {
    const user = userEvent.setup()
    mockApi({
      ...profileApi(payrollAdmin('bn')),
      'POST /hr/employees/e-1/salary': fail(422, 'PAYROLL_LOCKED_MONTH', 'The salary of 2026-11 is approved.', { locked_period: '2026-11' }),
    })
    renderRoutes(routes, '/hr/employees/e-1')

    await user.click(await screen.findByRole('tab', { name: 'বেতন' }))
    await user.click(await screen.findByRole('button', { name: 'নতুন বেতন (তারিখ থেকে)' }))
    const dialog = await screen.findByRole('dialog', { name: 'নতুন বেতন (তারিখ থেকে)' })
    for (const label of ['মূল বেতন', 'বাড়িভাড়া', 'চিকিৎসা ভাতা', 'যাতায়াত ভাতা', 'অন্যান্য ভাতা', 'উৎসে কর কর্তন (মাসিক)', 'ভবিষ্য তহবিল']) {
      expect(within(dialog).getByLabelText(label)).toBeInTheDocument()
    }
    expect(within(dialog).getByRole('status', { name: 'মোট বেতন' })).toHaveTextContent('৳25,000.00')
    await user.click(within(dialog).getByRole('button', { name: 'সেভ করুন' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('2026-11-এর বেতন আগেই অনুমোদিত; নতুন বেতন পরের মাস থেকে শুরু হতে পারে।')
  })
})

describe('Payroll runs (HR2)', () => {
  it('lists runs with filters and prepares a festival bonus run', async () => {
    const user = userEvent.setup()
    const queries: Record<string, string>[] = []
    const posted: Record<string, unknown>[] = []
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/payroll-runs': (_init, url) => {
        queries.push(Object.fromEntries(url.searchParams))
        return paged([run(), run({ id: 'run-0', number: 'PAY-000000', period: '2026-10', status: 'paid', totals: { gross: '44326.92', deductions: '2500.00', net: '41827.00', paid: '41827.00', owed: '0.00' } })])
      },
      'POST /hr/payroll-runs': (init) => {
        posted.push(JSON.parse(String(init.body)))
        return { status: 201, body: { success: true, data: runDetail({ id: 'run-2', number: 'PAY-000002', kind: 'bonus', festival_name: 'Eid-ul-Fitr', bonus_percent: '100.00' }), meta: { request_id: 't', skipped: [{ employee_id: 'e-9', code: 'EMP-000009', name: 'Rina Akter', reason: 'not_eligible' }] } } }
      },
      'GET /hr/payroll-runs/run-2': ok(runDetail({ id: 'run-2', number: 'PAY-000002', kind: 'bonus', festival_name: 'Eid-ul-Fitr', bonus_percent: '100.00' })),
    })
    const { router } = renderRoutes(routes, '/hr/payroll')

    expect(await screen.findByRole('link', { name: 'PAY-000001' })).toHaveAttribute('href', '/hr/payroll/run-1')
    expect(screen.getByText('Draft')).toBeInTheDocument()
    expect(screen.getAllByText('BDT 41,827.00').length).toBeGreaterThan(0)
    await user.click(screen.getByRole('combobox', { name: 'Filter by status' }))
    await user.click(await screen.findByRole('option', { name: 'Approved' }))
    await waitFor(() => expect(queries.at(-1)).toMatchObject({ status: 'approved', page: '1' }))

    await user.click(screen.getByRole('button', { name: 'New run' }))
    const dialog = await screen.findByRole('dialog', { name: 'New run' })
    await user.click(within(dialog).getByRole('combobox', { name: 'Run type' }))
    await user.click(await screen.findByRole('option', { name: 'Festival bonus' }))
    await user.click(within(dialog).getByRole('button', { name: 'Prepare' }))
    expect(await within(dialog).findByText('Required.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Festival'), 'Eid-ul-Fitr')
    await user.type(within(dialog).getByLabelText('Bonus (% of basic)'), '100')
    await user.click(within(dialog).getByRole('button', { name: 'Prepare' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/hr/payroll/run-2'))
    expect(posted[0]).toMatchObject({ branch_id: 'b-1', kind: 'bonus', festival_name: 'Eid-ul-Fitr', bonus_percent: '100' })
    expect(posted[0]!.period).toMatch(/^\d{4}-\d{2}$/)
    expect(toastMessage).toHaveBeenCalledWith('1 employee left out (no salary, or not due the bonus): Rina Akter')
  })

  it('shows a draft: totals by method, lines with warnings; edits a line inline and recalculates', async () => {
    const user = userEvent.setup()
    const patched: Record<string, unknown>[] = []
    const actions: string[] = []
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/payroll-runs/run-1': ok(runDetail()),
      'PATCH /hr/payroll-runs/run-1/lines/l-1': (init) => {
        patched.push(JSON.parse(String(init.body)))
        return ok(runDetail())
      },
      'POST /hr/payroll-runs/run-1/recalculate': () => {
        actions.push('recalculate')
        return ok(runDetail())
      },
    })
    renderRoutes(routes, '/hr/payroll/run-1')

    expect(await screen.findByRole('heading', { name: 'Payroll run PAY-000001' })).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /^Mobile wallet \(bKash \/ Nagad\) 1 BDT 21,827\.00/ })).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Notes for Karim Mia' })).getByText('Attendance not marked on 2 day(s); counted as present.')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Notes for Jamal Uddin' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('1 employee needs a look')
    expect(screen.getByText('PF BDT 1,500.00 · Advance BDT 1,000.00')).toBeInTheDocument()
    expect(screen.getByText('Absent 1 · Half days 1')).toBeInTheDocument()
    // Documents come after approval; the advice files need payroll.pay and an approved run.
    expect(screen.queryByRole('button', { name: 'Payslip of Karim Mia' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Bank advice (CSV)' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Edit the line of Karim Mia' }))
    const form = screen.getByRole('form', { name: 'Edit the line of Karim Mia' })
    await user.clear(within(form).getByLabelText('Additions'))
    await user.type(within(form).getByLabelText('Additions'), '500')
    await user.type(within(form).getByLabelText('Note for additions'), 'Sales target')
    await user.clear(within(form).getByLabelText('Advance recovery'))
    await user.type(within(form).getByLabelText('Advance recovery'), '0')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patched).toHaveLength(1))
    // Only what changed: an untouched TDS stays automatic.
    expect(patched[0]).toEqual({ additions: '500', additions_note: 'Sales target', advance_recovery: '0' })

    await user.click(screen.getByRole('button', { name: 'Recalculate' }))
    await waitFor(() => expect(actions).toEqual(['recalculate']))
  })

  it('approves only after a confirm that shows the totals', async () => {
    const user = userEvent.setup()
    const approved: string[] = []
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/payroll-runs/run-1': ok(runDetail()),
      'POST /hr/payroll-runs/run-1/approve': () => {
        approved.push('yes')
        return ok(runDetail({ status: 'approved' }))
      },
    })
    renderRoutes(routes, '/hr/payroll/run-1')

    await user.click(await screen.findByRole('button', { name: 'Approve' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Approve PAY-000001?' })
    expect(confirm).toHaveTextContent('2 employees · gross BDT 44,326.92 · deductions BDT 2,500.00 · net BDT 41,827.00')
    expect(approved).toEqual([])
    await user.click(within(confirm).getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(approved).toEqual(['yes']))
    expect(toastSuccess).toHaveBeenCalledWith('PAY-000001 approved and posted.')
  })

  it('does not offer the preparer the approval of their own run when a second approver is required', async () => {
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/settings': ok({ ...payrollSettings, payroll_second_approver: true }),
      'GET /hr/payroll-runs/run-1': ok(runDetail({ prepared_by: { id: 'u-1', name: 'Rahim Uddin' } })),
    })
    renderRoutes(routes, '/hr/payroll/run-1')

    expect(await screen.findByText('You prepared this run: someone else must approve it.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel run' })).toBeInTheDocument()
  })

  it('lets the preparer approve their own run when no second approver is required', async () => {
    const user = userEvent.setup()
    const approved: string[] = []
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/settings': ok(payrollSettings),
      'GET /hr/payroll-runs/run-1': ok(runDetail({ prepared_by: { id: 'u-1', name: 'Rahim Uddin' } })),
      'POST /hr/payroll-runs/run-1/approve': () => {
        approved.push('yes')
        return ok(runDetail({ status: 'approved' }))
      },
    })
    renderRoutes(routes, '/hr/payroll/run-1')

    await user.click(await screen.findByRole('button', { name: 'Approve' }))
    expect(screen.queryByText('You prepared this run: someone else must approve it.')).not.toBeInTheDocument()
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(approved).toEqual(['yes']))
  })

  it('keeps Approve for a user who cannot read the settings and shows the server refusal in their language', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(payrollAdmin('bn', ['branches.view', 'payroll.view', 'payroll.approve'])),
      'GET /branches': paged([]),
      'GET /hr/payroll-runs/run-1': ok(runDetail({ prepared_by: { id: 'u-1', name: 'Rahim Uddin' } })),
      'POST /hr/payroll-runs/run-1/approve': fail(422, 'SELF_APPROVAL', 'You cannot approve a payroll run you prepared yourself.'),
    })
    renderRoutes(routes, '/hr/payroll/run-1')

    await user.click(await screen.findByRole('button', { name: 'অনুমোদন দিন' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'অনুমোদন দিন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('নিজের তৈরি বা লেখা কিছু আপনি নিজে অনুমোদন দিতে পারবেন না।'))
  })

  it('pays all, or chosen lines with a part amount, and gates the bank / bKash advice on payroll.pay', async () => {
    const user = userEvent.setup()
    const paid: Record<string, unknown>[] = []
    const keys: (string | null)[] = []
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/payroll-runs/run-1': ok(runDetail({ status: 'approved', approved_by: { id: 'u-1', name: 'Rahim Uddin' }, approved_at: '2026-12-01T05:00:00Z' })),
      'POST /hr/payroll-runs/run-1/pay': (init) => {
        keys.push(new Headers(init.headers).get('Idempotency-Key'))
        paid.push(JSON.parse(String(init.body)))
        return ok(runDetail({ status: 'approved' }))
      },
    })
    renderRoutes(routes, '/hr/payroll/run-1')

    expect(await screen.findByRole('button', { name: 'Bank advice (CSV)' })).toHaveAttribute('data-download', '/hr/payroll-runs/run-1/advice?method=bank&format=csv')
    expect(screen.getByRole('button', { name: 'bKash advice (CSV)' })).toHaveAttribute('data-download', '/hr/payroll-runs/run-1/advice?method=mobile&format=csv')
    expect(screen.getByRole('button', { name: 'Payslip of Karim Mia' })).toHaveAttribute('data-download', '/hr/payroll-runs/run-1/lines/l-1/payslip')
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Pay' }))
    let dialog = await screen.findByRole('dialog', { name: 'Pay salaries of PAY-000001' })
    await user.type(within(dialog).getByLabelText('Reference'), 'Nov salary')
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }))
    await waitFor(() => expect(paid).toHaveLength(1))
    expect(paid[0]).toEqual({ paid_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), all: true, reference: 'Nov salary' })

    await user.click(screen.getByRole('button', { name: 'Pay' }))
    dialog = await screen.findByRole('dialog', { name: 'Pay salaries of PAY-000001' })
    await user.click(within(dialog).getByRole('checkbox', { name: 'Pay all (2 employees)' }))
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }))
    expect(await within(dialog).findByText('Choose at least one employee.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('checkbox', { name: 'Pay Karim Mia' }))
    await user.click(within(dialog).getByRole('checkbox', { name: 'Pay Jamal Uddin' }))
    const amount = within(dialog).getByRole('textbox', { name: 'Amount for Jamal Uddin' })
    await user.clear(amount)
    await user.type(amount, '25000')
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }))
    expect(await within(dialog).findByText('More than 0 and up to BDT 20,000.00.')).toBeInTheDocument()
    await user.clear(amount)
    await user.type(amount, '10000')
    await user.click(within(dialog).getByRole('combobox', { name: 'Pay by' }))
    await user.click(await screen.findByRole('option', { name: 'Cash' }))
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }))
    await waitFor(() => expect(paid).toHaveLength(2))
    expect(paid[1]).toEqual({ paid_on: expect.any(String), method: 'cash', lines: [{ line_id: 'l-1' }, { line_id: 'l-2', amount: '10000' }] })
    // Every payment carries its own Idempotency-Key (the route is idempotent).
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBeTruthy()
    expect(keys[1]).not.toBe(keys[0])
  })

  it('hides Pay and the advice files from a viewer without payroll.pay, and reads the run in Bangla', async () => {
    mockApi({
      'GET /auth/me': ok(payrollAdmin('bn', [...HR_MANAGER_PERMISSIONS, 'payroll.view'])),
      'GET /branches': paged([]),
      'GET /hr/payroll-runs/run-1': ok(runDetail({ status: 'approved' })),
    })
    renderRoutes(routes, '/hr/payroll/run-1')

    expect(await screen.findByRole('heading', { name: 'বেতন রান PAY-000001' })).toBeInTheDocument()
    expect(screen.getByText('অনুমোদিত')).toBeInTheDocument()
    for (const header of ['কর্মী', 'বিনা বেতনের দিন', 'মোট প্রাপ্য', 'ওভারটাইম', 'বোনাস', 'কর্তন', 'নিট বেতন', 'পরিশোধ']) {
      expect(screen.getAllByRole('columnheader', { name: header }).length).toBeGreaterThan(0)
    }
    expect(screen.getByText('2 দিনের হাজিরা দেওয়া হয়নি; উপস্থিত ধরা হয়েছে।')).toBeInTheDocument()
    expect(screen.getByText('অনুপস্থিত 1 · অর্ধদিবস 1')).toBeInTheDocument()
    expect(screen.getByText('ভবিষ্য তহবিল ৳1,500.00 · অগ্রিম ৳1,000.00')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'বেতন শিট' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Karim Mia-এর পে-স্লিপ' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'পরিশোধ করুন' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'ব্যাংক অ্যাডভাইস (CSV)' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'বিকাশ অ্যাডভাইস (CSV)' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'রান বাতিল' })).not.toBeInTheDocument()
  })
})

describe('Advances and loans (HR2)', () => {
  it('lists advances, gives one with installments, and cancels one with nothing recovered', async () => {
    const user = userEvent.setup()
    const given: Record<string, unknown>[] = []
    const cancelled: string[] = []
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/advances': paged([advance()]),
      'GET /hr/advances/adv-1': ok({ ...advance(), recoveries: [] }),
      'GET /hr/employees': paged([employeeRow]),
      'POST /hr/advances': (init) => {
        given.push(JSON.parse(String(init.body)))
        return { status: 201, body: { success: true, data: advance({ id: 'adv-2', number: 'ADV-000002' }), meta: { request_id: 't' } } }
      },
      'POST /hr/advances/adv-1/cancel': () => {
        cancelled.push('adv-1')
        return ok(advance({ status: 'cancelled' }))
      },
    })
    renderRoutes(routes, '/hr/advances')

    expect(await screen.findByRole('button', { name: 'ADV-000001' })).toBeInTheDocument()
    expect(within(screen.getByRole('table')).getByText('Being recovered')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Give advance / loan' }))
    const dialog = await screen.findByRole('dialog', { name: 'Give advance / loan' })
    await user.type(within(dialog).getByLabelText('Amount'), '6000')
    await user.type(within(dialog).getByLabelText('Monthly installment'), '7000')
    await user.click(within(dialog).getByRole('button', { name: 'Give' }))
    expect(await within(dialog).findByText('Choose an employee.')).toBeInTheDocument()
    expect(within(dialog).getByText('The installment cannot be more than the amount.')).toBeInTheDocument()

    await user.type(within(dialog).getByPlaceholderText('Name, code or phone'), 'Karim')
    await user.click(await within(dialog).findByRole('button', { name: /Karim Mia/ }))
    await user.clear(within(dialog).getByLabelText('Monthly installment'))
    await user.type(within(dialog).getByLabelText('Monthly installment'), '1500')
    await user.click(within(dialog).getByRole('combobox', { name: 'Type' }))
    await user.click(await screen.findByRole('option', { name: 'Loan' }))
    await user.type(within(dialog).getByLabelText('Reason'), 'Wedding')
    await user.click(within(dialog).getByRole('button', { name: 'Give' }))
    await waitFor(() => expect(given).toHaveLength(1))
    expect(given[0]).toMatchObject({ employee_id: 'e-1', kind: 'loan', amount: '6000', installment_amount: '1500', method: 'cash', reference: null, reason: 'Wedding' })
    expect(given[0]!.start_period).toMatch(/^\d{4}-\d{2}$/)

    await user.click(screen.getByRole('button', { name: 'ADV-000001' }))
    const detail = await screen.findByRole('dialog', { name: 'Advance ADV-000001' })
    expect(await within(detail).findByText('Nothing recovered yet.')).toBeInTheDocument()
    await user.click(within(detail).getByRole('button', { name: 'Cancel advance' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Cancel ADV-000001?' })
    await user.click(within(confirm).getByRole('button', { name: 'Cancel advance' }))
    await waitFor(() => expect(cancelled).toEqual(['adv-1']))
  })

  it('shows the recoveries per run and no cancel once something is recovered', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/advances': paged([advance({ recovered_amount: '1000.00', remaining: '4000.00' })]),
      'GET /hr/advances/adv-1': ok({
        ...advance({ recovered_amount: '1000.00', remaining: '4000.00' }),
        recoveries: [{ id: 'rc-1', run: { id: 'run-1', number: 'PAY-000001', period: '2026-11', status: 'approved' }, amount: '1000.00', reversed: false, created_at: '2026-12-01T05:00:00Z' }],
      }),
    })
    renderRoutes(routes, '/hr/advances')

    await user.click(await screen.findByRole('button', { name: 'ADV-000001' }))
    const detail = await screen.findByRole('dialog', { name: 'Advance ADV-000001' })
    expect(await within(detail).findByRole('link', { name: 'PAY-000001' })).toHaveAttribute('href', '/hr/payroll/run-1')
    expect(within(detail).getByText('BDT 4,000.00')).toBeInTheDocument()
    expect(within(detail).queryByRole('button', { name: 'Cancel advance' })).not.toBeInTheDocument()
  })
})

describe('My payslips (HR2)', () => {
  it('lists the signed-in staff member’s payslips with a PDF each', async () => {
    mockApi({
      'GET /auth/me': ok(staffMember()),
      'GET /branches': paged([]),
      'GET /hr/me': ok({ employee: { id: 'e-1', code: 'EMP-000001', name: 'Karim Mia', branch_id: 'b-1', status: 'active' }, date: '2026-12-01', today: null }),
      'GET /hr/me/payslips': ok([{ line_id: 'l-1', run: { id: 'run-1', number: 'PAY-000001', kind: 'salary', period: '2026-11', festival_name: null, status: 'paid' }, net_pay: '21827.00', paid_amount: '21827.00', payslip_url: '/api/v1/hr/me/payslips/l-1' }]),
    })
    renderRoutes(routes, '/hr/payslips')

    expect(await screen.findByRole('row', { name: /BDT 21,827\.00 BDT 21,827\.00 Paid/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Payslip (PDF)' })).toHaveAttribute('data-download', '/hr/me/payslips/l-1')
  })

  it('opens for a linked employee whose role has no HR permission, as the API does (AC0)', async () => {
    mockApi({
      'GET /auth/me': ok({ ...staffMember(), permissions: ['branches.view', 'sales.view'] }),
      'GET /branches': paged([]),
      'GET /hr/me': ok({ employee: { id: 'e-1', code: 'EMP-000001', name: 'Karim Mia', branch_id: 'b-1', status: 'active' }, date: '2026-12-01', today: null }),
      'GET /hr/me/payslips': ok([{ line_id: 'l-1', run: { id: 'run-1', number: 'PAY-000001', kind: 'salary', period: '2026-11', festival_name: null, status: 'paid' }, net_pay: '21827.00', paid_amount: '21827.00', payslip_url: '/api/v1/hr/me/payslips/l-1' }]),
    })
    renderRoutes(routes, '/hr/payslips')

    expect(await screen.findByRole('row', { name: /BDT 21,827\.00 BDT 21,827\.00 Paid/ })).toBeInTheDocument()
    const tabs = screen.getByRole('navigation', { name: 'HR sections' })
    expect(within(tabs).getAllByRole('link').map((l) => l.textContent)).toEqual(['My payslips', 'My roster'])
  })

  it('tells an unlinked user to ask HR', async () => {
    mockApi({ 'GET /auth/me': ok(staffMember()), 'GET /branches': paged([]), 'GET /hr/me': ok({ employee: null, date: '2026-12-01', today: null }) })
    renderRoutes(routes, '/hr/payslips')
    expect(await screen.findByText('Your account is not linked to an employee. Ask HR to link it.')).toBeInTheDocument()
  })
})

describe('Payroll settings (HR2)', () => {
  it('explains and saves every payroll rule', async () => {
    const user = userEvent.setup()
    const saved: Record<string, unknown>[] = []
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/settings': ok(payrollSettings),
      'GET /hr/leave-types': ok([]),
      'PUT /hr/settings': (init) => {
        saved.push(JSON.parse(String(init.body)))
        return ok(payrollSettings)
      },
    })
    renderRoutes(routes, '/hr/settings')

    const form = await screen.findByRole('form', { name: 'Payroll' })
    expect(within(form).getByText('Hourly pay = basic ÷ this (usually 208).')).toBeInTheDocument()
    await user.clear(within(form).getByLabelText('Late days that make one unpaid day'))
    await user.type(within(form).getByLabelText('Late days that make one unpaid day'), '3')
    await user.clear(within(form).getByLabelText('Provident fund: employee (% of basic)'))
    await user.type(within(form).getByLabelText('Provident fund: employee (% of basic)'), '120')
    await user.click(within(form).getByRole('button', { name: 'Save payroll settings' }))
    expect(await within(form).findByText('From 0 to 100, with up to 2 decimals.')).toBeInTheDocument()
    await user.clear(within(form).getByLabelText('Provident fund: employee (% of basic)'))
    await user.type(within(form).getByLabelText('Provident fund: employee (% of basic)'), '5')
    await user.click(within(form).getByRole('switch', { name: /share of the bonus/ }))
    expect(within(form).getByRole('switch', { name: 'A second person must approve payroll' })).toHaveAccessibleDescription('When on, whoever prepared a payroll run cannot approve it themselves.')
    await user.click(within(form).getByRole('switch', { name: 'A second person must approve payroll' }))
    await user.click(within(form).getByRole('button', { name: 'Save payroll settings' }))

    await waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]).toEqual({
      absence_basis: 'gross', half_day_counts: '0.50', late_days_per_absence: 3, unmarked_as: 'present', overtime_multiplier: '2.00', overtime_hours_basis: 208,
      pf_employee_percent: '5', pf_employer_percent: '0.00', round_net_to: '1', festival_bonus_percent: '100.00', festival_bonus_min_service_months: 12, festival_bonus_prorate: true,
      payroll_second_approver: true,
    })
  })

  it('says at a switch why the server refuses it', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/settings': ok(payrollSettings),
      'GET /hr/leave-types': ok([]),
      'PUT /hr/settings': fail(422, 'VALIDATION_FAILED', 'The given data was invalid.', { payroll_second_approver: ['There is only one approver.'], festival_bonus_prorate: ['Choose one.'] }),
    })
    renderRoutes(routes, '/hr/settings')
    await user.click(await screen.findByRole('button', { name: 'Save payroll settings' }))
    expect(await screen.findByText('There is only one approver.')).toBeInTheDocument()
    expect(screen.getByText('Choose one.')).toBeInTheDocument()
  })
})

import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { todayIso } from '@/features/hr/helpers'
import { installmentPlan, shiftPeriod } from '@/features/hr/payroll-helpers'
import { addDaysIso, weekStart } from '@/features/hr/roster-helpers'
import type { RosterGrid } from '@/features/hr/roster-api'
import { resetAdminLocale } from '@/i18n/runtime'
import { useSessionStore } from '@/stores/session-store'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { advance, payrollAdmin, run, runDetail } from './payroll-test-data'
import { employeeRow, hrManager, paged } from './test-data'

vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: vi.fn(), success: vi.fn(), message: vi.fn() }) }
})

beforeEach(() => {
  localStorage.clear()
  useSessionStore.setState({ activeBranchId: 'b-1' })
})
afterEach(() => resetAdminLocale())

/** UX-HR-01..05: the HR & Payroll UI/UX review fixes (docs/audit/modules/hr-payroll-ui-ux-improvement.md). */

const overlay = () => document.querySelector('[data-slot="dialog-overlay"]') as Element

const grid = (from: string, to: string): RosterGrid => {
  const days = Array.from({ length: 7 }, (_, i) => addDaysIso(from, i)).filter((d) => d <= to)
  return {
    branch_id: 'b-1', from, to,
    defaults: { work_starts_at: '09:00', work_hours_per_day: '8', weekly_off_days: [5] },
    days: days.map((date) => ({ date, day: null, holiday: null })),
    shifts: [{ id: 's-m', branch_id: null, name: 'Morning', code: 'M', starts_at: '09:00', ends_at: '17:00', break_minutes: 60, work_minutes: 420, crosses_midnight: false, color: null, is_active: true }],
    rows: [{
      employee: { id: 'e-1', code: 'EMP-000001', name: 'Karim Mia', name_bn: null, designation: 'Salesman', joined_on: '2026-01-01', left_on: null },
      cells: {}, totals: { shift_days: 0, off_days: 0, hours: '0.00' },
    }],
  }
}

describe('Duty roster asks before dropping unsaved shifts (UX-HR-01)', () => {
  it('asks before moving to another week, keeps the draft on Cancel, and moves on Discard', async () => {
    const user = userEvent.setup()
    const from = weekStart(todayIso())
    const weeks: string[] = []
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/roster': (_init: RequestInit, url: URL) => {
        weeks.push(url.searchParams.get('from')!)
        return ok(grid(url.searchParams.get('from')!, url.searchParams.get('to')!))
      },
    })
    const { router } = renderRoutes(routes, '/hr/roster')

    const table = await screen.findByRole('table', { name: 'Duty roster' })
    await user.click(within(table).getAllByRole('combobox', { name: /^Karim Mia on/ })[0]!)
    await user.click(await screen.findByRole('option', { name: 'M 09:00–17:00' }))
    expect(screen.getByText('1 unsaved changes')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Next week' }))
    let confirm = await screen.findByRole('alertdialog', { name: 'Discard 1 unsaved change?' })
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(screen.getByText('1 unsaved changes')).toBeInTheDocument()
    expect(weeks).not.toContain(addDaysIso(from, 7))

    // Leaving the page asks through the shared guard.
    act(() => { void router.navigate('/hr/employees') })
    const leave = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(leave).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/hr/roster')

    await user.click(screen.getByRole('button', { name: 'Next week' }))
    confirm = await screen.findByRole('alertdialog', { name: 'Discard 1 unsaved change?' })
    await user.click(within(confirm).getByRole('button', { name: 'Discard changes' }))
    await waitFor(() => expect(weeks).toContain(addDaysIso(from, 7)))
    await waitFor(() => expect(screen.queryByText('1 unsaved changes')).not.toBeInTheDocument())
  })
})

describe('Pay dialog shows what it will pay (UX-HR-02)', () => {
  it('previews the count and total for all or the chosen lines, and ignores a stray outside click', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/payroll-runs/run-1': ok(runDetail({ status: 'approved', approved_by: { id: 'u-1', name: 'Rahim Uddin' }, approved_at: '2026-12-01T05:00:00Z' })),
    })
    renderRoutes(routes, '/hr/payroll/run-1')

    await user.click(await screen.findByRole('button', { name: 'Pay' }))
    const dialog = await screen.findByRole('dialog', { name: 'Pay salaries of PAY-000001' })
    expect(within(dialog).getByTestId('pay-preview')).toHaveTextContent('Pays 2 employees · BDT 41,827.00')

    await user.click(within(dialog).getByRole('checkbox', { name: 'Pay all (2 employees)' }))
    expect(within(dialog).queryByTestId('pay-preview')).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('checkbox', { name: 'Pay Jamal Uddin' }))
    const amount = within(dialog).getByRole('textbox', { name: 'Amount for Jamal Uddin' })
    await user.clear(amount)
    await user.type(amount, '5000')
    expect(within(dialog).getByTestId('pay-preview')).toHaveTextContent('Pays 1 employee · BDT 5,000.00')

    await user.click(overlay())
    expect(screen.getByRole('dialog', { name: 'Pay salaries of PAY-000001' })).toBeInTheDocument()
  })
})

describe('Employee form marks the required fields (UX-HR-03)', () => {
  it('stars Name, Phone, Branch and Joining date, explains the star, and ignores a stray outside click', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/departments': ok([]),
      'GET /hr/designations': ok([]),
      'GET /hr/employees': paged([employeeRow]),
    })
    renderRoutes(routes, '/hr/employees')

    await user.click(await screen.findByRole('button', { name: 'New employee' }))
    const dialog = await screen.findByRole('dialog', { name: 'New employee' })
    expect(within(dialog).getByText('Fields marked * are required.')).toBeInTheDocument()
    for (const label of ['Name', 'Phone', 'Joining date']) expect(within(dialog).getByLabelText(label)).toHaveAttribute('aria-required', 'true')
    expect(within(dialog).getByRole('combobox', { name: 'Branch' })).toHaveAttribute('aria-required', 'true')
    expect(within(dialog).getByLabelText('NID number')).not.toHaveAttribute('aria-required')

    await user.type(within(dialog).getByLabelText('Name'), 'Nasima')
    await user.click(overlay())
    expect(screen.getByRole('dialog', { name: 'New employee' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Nasima')
  })
})

describe('Give advance shows the repayment plan (UX-HR-04)', () => {
  it('works out the plan as the server recovers it', () => {
    expect(installmentPlan('6000', '1500')).toEqual({ count: 4, last: '1500.00' })
    expect(installmentPlan('5000', '1500')).toEqual({ count: 4, last: '500.00' })
    expect(installmentPlan('1000.50', '1000.50')).toEqual({ count: 1, last: '1000.50' })
    expect(installmentPlan('100', '200')).toBeNull()
    expect(installmentPlan('100', '0')).toBeNull()
    expect(installmentPlan('abc', '10')).toBeNull()
    expect(shiftPeriod('2026-11', 3)).toBe('2027-02')
    expect(shiftPeriod('2026-12', 0)).toBe('2026-12')
  })

  it('shows the plan line, marks the required fields, and ignores a stray outside click', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/advances': paged([advance()]),
      'GET /hr/employees': paged([employeeRow]),
    })
    renderRoutes(routes, '/hr/advances')

    await user.click(await screen.findByRole('button', { name: 'Give advance / loan' }))
    const dialog = await screen.findByRole('dialog', { name: 'Give advance / loan' })
    expect(within(dialog).getByText('Fields marked * are required.')).toBeInTheDocument()
    for (const label of ['Amount', 'Given on', 'Monthly installment', 'Recover from month']) expect(within(dialog).getByLabelText(label)).toHaveAttribute('aria-required', 'true')
    expect(within(dialog).getByPlaceholderText('Name, code or phone')).toHaveAttribute('aria-required', 'true')
    expect(within(dialog).getByLabelText('Reference')).not.toHaveAttribute('aria-required')

    const start = within(dialog).getByLabelText('Recover from month')
    await user.clear(start)
    await user.type(start, '2026-11')
    await user.type(within(dialog).getByLabelText('Amount'), '5000')
    await user.type(within(dialog).getByLabelText('Monthly installment'), '1500')
    expect(within(dialog).getByTestId('advance-plan')).toHaveTextContent('Planned: 4 monthly installments, November 2026 – February 2027 (the last one BDT 500.00).')

    await user.clear(within(dialog).getByLabelText('Monthly installment'))
    await user.type(within(dialog).getByLabelText('Monthly installment'), '7000')
    expect(within(dialog).queryByTestId('advance-plan')).not.toBeInTheDocument()

    await user.click(overlay())
    expect(screen.getByRole('dialog', { name: 'Give advance / loan' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Amount')).toHaveValue('5000')
  })
})

describe('Lists say when filters hide everything (UX-HR-05)', () => {
  it('offers Clear filters on an empty filtered employee list and goes back to the default view', async () => {
    const user = userEvent.setup()
    const queries: Record<string, string>[] = []
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/departments': ok([]),
      'GET /hr/designations': ok([]),
      'GET /hr/employees': (_init: RequestInit, url: URL) => {
        queries.push(Object.fromEntries(url.searchParams))
        return url.searchParams.get('search') ? paged([]) : paged([employeeRow])
      },
    })
    const { router } = renderRoutes(routes, '/hr/employees?q=zzz')

    expect(await screen.findByText('Nothing matches these filters')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(await screen.findByRole('link', { name: 'Karim Mia' })).toBeInTheDocument()
    expect(router.state.location.search).not.toContain('q=zzz')
    expect(queries.at(-1)).toMatchObject({ status: 'active' })
    expect(queries.at(-1)).not.toHaveProperty('search')
  })

  it('keeps the plain empty text when nothing is filtered, and offers Clear filters on payroll runs', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/payroll-runs': (_init: RequestInit, url: URL) => (url.searchParams.get('status') ? paged([]) : paged([run()])),
    })
    const { router } = renderRoutes(routes, '/hr/payroll?status=paid')

    expect(await screen.findByText('Nothing matches these filters')).toBeInTheDocument()
    expect(screen.queryByText('No payroll runs yet.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(await screen.findByRole('link', { name: 'PAY-000001' })).toBeInTheDocument()
    expect(router.state.location.search).not.toContain('status=paid')
  })
})

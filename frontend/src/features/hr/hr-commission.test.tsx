import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { resetAdminLocale } from '@/i18n/runtime'
import { useSessionStore } from '@/stores/session-store'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { payrollAdmin } from './payroll-test-data'
import { employeeDetail, hrManager, paged } from './test-data'

/** HR3c: the month's sales commission and the percent on the employee form. */
describe('Sales commission (HR3c)', () => {
  beforeEach(() => {
    localStorage.clear()
    useSessionStore.setState({ activeBranchId: 'b-1' })
  })
  afterEach(() => resetAdminLocale())

  const rows = [
    { employee_id: 'e-1', code: 'EMP-000001', name: 'Karim Mia', user_id: 'u-4', percent: '2.00', sale_count: 12, sales: '50000.00', returns: '1000.00', net: '49000.00', commission: '980.00' },
    { employee_id: 'e-2', code: 'EMP-000002', name: 'Rina Akter', user_id: 'u-5', percent: '1.50', sale_count: 0, sales: '0.00', returns: '0.00', net: '0.00', commission: '0.00' },
  ]

  it('lists what each staff member sold net of returns and the commission it earns, with totals', async () => {
    const urls: string[] = []
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/commission': (_init, url) => {
        urls.push(url.search)
        return ok(url.searchParams.get('month') === '2026-10' ? [] : rows, { totals: { sales: '50000.00', returns: '1000.00', net: '49000.00', commission: '980.00' } })
      },
    })
    renderRoutes(routes, '/hr/commission')

    const karim = await screen.findByTestId('commission-row-EMP-000001')
    expect(within(karim).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Karim MiaEMP-000001', '2.00%', '12', 'BDT 50,000.00', 'BDT 1,000.00', 'BDT 49,000.00', 'BDT 980.00'])
    expect(within(screen.getByTestId('commission-row-EMP-000002')).getAllByRole('cell')[6]).toHaveTextContent('BDT 0.00')
    expect(within(screen.getByTestId('commission-totals')).getAllByRole('cell')[6]).toHaveTextContent('BDT 980.00')
    expect(urls[0]).toContain('branch_id=b-1')
    const tabs = screen.getByRole('navigation', { name: 'HR sections' })
    expect(within(tabs).getByRole('link', { name: 'Commission' })).toHaveAttribute('aria-current', 'page')

    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2026-10' } })
    expect(await screen.findByText('Nobody earns commission in this branch.')).toBeInTheDocument()
  })

  it('lets payroll managers set the commission percent on the employee form; HR managers never see it', async () => {
    const user = userEvent.setup()
    const patched: Record<string, unknown>[] = []
    const detail = employeeDetail({ numbers_masked: false, nid: '1234567890', mobile_wallet: '01711000001', commission_percent: '2.00' })
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/employees/e-1': ok(detail),
      'GET /hr/departments': ok([]),
      'GET /hr/designations': ok([]),
      'GET /hr/leave-requests': paged([]),
      'GET /hr/employees/e-1/leave-balances': ok({ employee_id: 'e-1', year: 2026, balances: [] }),
      'GET /hr/employees/e-1/salary': ok({ employee_id: 'e-1', current: null, history: [], locked_through: null }),
      'PATCH /hr/employees/e-1': (init) => {
        patched.push(JSON.parse(String(init.body)))
        return ok({ ...detail, commission_percent: '3.50' })
      },
    })
    renderRoutes(routes, '/hr/employees/e-1')

    expect(await screen.findByRole('heading', { name: 'Karim Mia' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit Karim Mia' })
    const percent = within(dialog).getByLabelText('Sales commission %')
    expect(percent).toHaveValue('2.00')
    await user.clear(percent)
    await user.type(percent, '3.5')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patched).toHaveLength(1))
    expect(patched[0]?.commission_percent).toBe('3.5')
  })

  it('hides the percent from HR managers without payroll rights (the API leaves it out)', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/employees/e-1': ok(employeeDetail({ numbers_masked: false })),
      'GET /hr/departments': ok([]),
      'GET /hr/designations': ok([]),
      'GET /hr/leave-requests': paged([]),
      'GET /hr/employees/e-1/leave-balances': ok({ employee_id: 'e-1', year: 2026, balances: [] }),
    })
    renderRoutes(routes, '/hr/employees/e-1')

    expect(await screen.findByRole('heading', { name: 'Karim Mia' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit Karim Mia' })
    expect(within(dialog).queryByLabelText('Sales commission %')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Commission' })).not.toBeInTheDocument()
  })
})

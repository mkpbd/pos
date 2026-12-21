import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { useSessionStore } from '@/stores/session-store'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { payrollAdmin, payrollSettings, run, runDetail } from './payroll-test-data'
import { employeeDetail, employeeRow, hrManager, leaveRequest, leaveTypes, paged } from './test-data'

/** Module audit 10 (docs/audit/modules/hr-payroll-audit.md): HR-01 (UI side), HR-02. */

beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))

describe('HR-01: no Approve on one’s own leave', () => {
  it('hides Approve where the server says the caller may not approve, keeps Reject, and keeps Approve for older servers', async () => {
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/leave-types': ok(leaveTypes),
      'GET /hr/leave-requests': paged([
        leaveRequest({ id: 'lr-own', employee: { id: 'e-me', code: 'EMP-000002', name: 'Salma Manager', branch_id: 'b-1' }, can_approve: false }),
        leaveRequest({ id: 'lr-team', employee: { id: 'e-1', code: 'EMP-000001', name: 'Karim Mia', branch_id: 'b-1' }, can_approve: true }),
        leaveRequest({ id: 'lr-old', employee: { id: 'e-3', code: 'EMP-000003', name: 'Rina Akter', branch_id: 'b-1' } }),
      ]),
    })
    renderRoutes(routes, '/hr/leave/requests')

    expect(await screen.findByRole('button', { name: 'Approve leave of Karim Mia' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Approve leave of Rina Akter' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve leave of Salma Manager' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reject leave of Salma Manager' })).toBeInTheDocument()
  })
})

describe('HR-02: employee and payroll-run lists keep their filters in the URL', () => {
  it('employees: the URL drives the list and the profile back arrow returns to it', async () => {
    const user = userEvent.setup()
    const queries: Record<string, string>[] = []
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/departments': ok([{ id: 'd-1', name: 'Sales', employees: 1 }]),
      'GET /hr/designations': ok([]),
      'GET /hr/employees': (_init, url) => { queries.push(Object.fromEntries(url.searchParams)); return paged([employeeRow]) },
      'GET /hr/employees/e-1': ok(employeeDetail()),
      'GET /hr/leave-requests': paged([]),
      'GET /hr/employees/e-1/leave-balances': ok({ employee_id: 'e-1', year: 2026, balances: [] }),
      'GET /hr/employees/e-1/salary': ok({ employee_id: 'e-1', current: null, history: [], locked_through: null }),
    })
    renderRoutes(routes, '/hr/employees?status=__all&department=d-1&q=karim&page=2')

    const link = await screen.findByRole('link', { name: 'Karim Mia' })
    expect(queries[0]).toMatchObject({ department_id: 'd-1', search: 'karim', page: '2' })
    expect(queries[0]).not.toHaveProperty('status')
    expect(screen.getByRole('textbox', { name: 'Search employees' })).toHaveValue('karim')

    await user.click(link)
    expect(await screen.findByRole('link', { name: 'All employees' })).toHaveAttribute('href', '/hr/employees?status=__all&department=d-1&q=karim&page=2')
  })

  it('employees: a filter change resets the page in the same URL update', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(hrManager()),
      'GET /branches': paged([]),
      'GET /hr/departments': ok([]),
      'GET /hr/designations': ok([]),
      'GET /hr/employees': paged([employeeRow]),
    })
    const { router } = renderRoutes(routes, '/hr/employees?page=3')

    await user.type(await screen.findByRole('textbox', { name: 'Search employees' }), 'K')
    await waitFor(() => expect(router.state.location.search).toBe('?q=K'))
  })

  it('payroll runs: the URL drives the list, the run link carries it and the back arrow returns to it', async () => {
    const user = userEvent.setup()
    const queries: Record<string, string>[] = []
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/settings': ok(payrollSettings),
      'GET /hr/payroll-runs': (_init, url) => { queries.push(Object.fromEntries(url.searchParams)); return paged([run()]) },
      'GET /hr/payroll-runs/run-1': ok(runDetail()),
      'GET /hr/advances': paged([]),
    })
    renderRoutes(routes, '/hr/payroll?period=2026-11&status=draft&kind=nope')

    await user.click(await screen.findByRole('link', { name: 'PAY-000001' }))
    expect(queries[0]).toMatchObject({ period: '2026-11', status: 'draft' })
    expect(queries[0]).not.toHaveProperty('kind') // an unknown kind falls back to all
    expect(await screen.findByRole('link', { name: 'All runs' })).toHaveAttribute('href', '/hr/payroll?period=2026-11&status=draft&kind=nope')
  })
})

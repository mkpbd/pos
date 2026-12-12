import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { makeCurrentUser, openSessionReport, posCashier } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/**
 * REG1: closing by note / coin count, a manager's PIN for a variance beyond the register's
 * limit, blind close, safe drops, and the register's close controls.
 */
const xReport = openSessionReport({
  cash: { opening_float: '500.00', cash_in: '1250.00', cash_out: '100.00', safe_drops: '0.00', expected: '1650.00', counted: null, variance: null },
  by_method: [{ method: 'cash', label: 'Cash', in: '1250.00', out: '100.00', net: '1150.00' }],
  blind: false,
  approval_store_id: 's-1',
})

describe('REG1 register close controls', () => {
  it('counts the drawer by notes and coins and gets a manager PIN for a variance beyond the limit', async () => {
    const user = userEvent.setup()
    const closes: unknown[] = []
    const approvals: unknown[] = []
    let report: Record<string, unknown> = xReport
    mockApi({
      // AC0: an operator who may neither sell nor list branches — the report names the store to ask at.
      'GET /auth/me': ok(makeCurrentUser({ ...posCashier(), permissions: ['cash_registers.operate'] })),
      'GET /register-sessions/current': () => ok(report['status'] === 'open' ? report : null),
      'GET /register-sessions/ses-1': () => ok(report),
      'GET /pos/approvers': ok([{ id: 'u-9', name: 'Manager Mina' }]),
      'POST /pos/approvals': (init) => {
        approvals.push(JSON.parse(String(init.body)))
        return { status: 201, body: { success: true, data: { id: 'ap-1', action: 'register_close', approver: { id: 'u-9', name: 'Manager Mina' }, expires_at: '2026-12-11T12:10:00Z' }, meta: {} } }
      },
      'POST /register-sessions/ses-1/close': (init) => {
        const body = JSON.parse(String(init.body)) as { approval_id?: string }
        closes.push(body)
        if (!body.approval_id) return fail(422, 'VARIANCE_APPROVAL_REQUIRED', 'The drawer is 50.00 off.', { variance: '-50.00', limit: '20.00' })
        report = {
          ...xReport, status: 'closed', expected_cash: '1650.00', counted_cash: '1600.00', variance: '-50.00', closed_at: '2026-10-31T12:00:00Z',
          closed_by: { id: 'u-4', name: 'Pos Cashier' }, closing_notes: null,
          counted_denominations: [{ value: '500.00', count: 3 }, { value: '100.00', count: 1 }],
          variance_approved_by: { id: 'u-9', name: 'Manager Mina' },
          cash: { ...xReport.cash, counted: '1600.00', variance: '-50.00' },
        }
        return ok(report)
      },
    })
    renderRoutes(routes, '/cash-registers/sessions/ses-1')

    await user.click(await screen.findByRole('button', { name: 'Close session' }))
    const dialog = await screen.findByRole('dialog', { name: 'Close SES-MAIN-000001' })
    await user.click(within(dialog).getByRole('button', { name: 'Count notes and coins' }))
    await user.type(within(dialog).getByLabelText('Number of 500 notes'), '3')
    await user.type(within(dialog).getByLabelText('Number of 100 notes'), '1')
    expect(within(dialog).getByTestId('denomination-total')).toHaveTextContent('Counted: BDT 1,600.00')
    expect(within(dialog).getByTestId('variance-preview')).toHaveTextContent('BDT -50.00 · Short')
    await user.click(within(dialog).getByRole('button', { name: 'Close session' }))

    // The server wants a manager: the cashier asks for one, who approves by PIN; the close is retried with the approval.
    expect(await within(dialog).findByText(/more than this register allows \(BDT 20\.00\)/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Ask a manager' }))
    const approval = await screen.findByRole('dialog', { name: 'Approve closing the register' })
    expect(await within(approval).findByRole('radio', { name: 'Manager Mina' })).toHaveAttribute('aria-checked', 'true')
    await user.keyboard('9753{Enter}')

    expect(await screen.findByText('Z report (final)')).toBeInTheDocument()
    expect(approvals).toEqual([{ action: 'register_close', approver_id: 'u-9', pin: '9753', store_id: 's-1', details: { session_id: 'ses-1' } }])
    expect(closes).toEqual([
      { counted_cash: '1600.00', notes: null, denominations: [{ value: '500', count: 3 }, { value: '100', count: 1 }] },
      { counted_cash: '1600.00', notes: null, denominations: [{ value: '500', count: 3 }, { value: '100', count: 1 }], approval_id: 'ap-1' },
    ])
    expect(screen.getByText('Variance approved by Manager Mina')).toBeInTheDocument()
    const notes = screen.getByRole('table', { name: 'Notes and coins counted' })
    expect(within(notes).getAllByRole('row')).toHaveLength(3)
    expect(within(notes).getAllByRole('row')[1]).toHaveTextContent('500.00')
    expect(within(notes).getAllByRole('row')[1]).toHaveTextContent('1,500.00')
  })

  it('shows a cashier on a blind register no figures until the drawer is counted', async () => {
    const user = userEvent.setup()
    const blind = openSessionReport({
      blind: true,
      cash: { opening_float: '500.00', cash_in: null, cash_out: null, safe_drops: null, expected: null, counted: null, variance: null },
    })
    mockApi({
      'GET /auth/me': ok(posCashier()),
      'GET /register-sessions/current': ok(blind),
      'GET /register-sessions/ses-1': ok(blind),
    })
    renderRoutes(routes, '/cash-registers/sessions/ses-1')

    expect(await screen.findByTestId('blind-notice')).toHaveTextContent('Blind close: amounts are shown once the session is closed.')
    expect(screen.queryByTestId('expected-cash')).not.toBeInTheDocument()
    expect(screen.queryByText('By payment method')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Close session' }))
    const dialog = await screen.findByRole('dialog', { name: 'Close SES-MAIN-000001' })
    expect(dialog).toHaveTextContent('Blind close: the expected cash is shown after you close.')
    expect(dialog).not.toHaveTextContent('Expected:')
    await user.type(within(dialog).getByLabelText('Cash counted'), '480')
    expect(within(dialog).queryByTestId('variance-preview')).not.toBeInTheDocument()
  })

  it('records a safe drop as a cash out of its own kind', async () => {
    const user = userEvent.setup()
    let moved: unknown
    let report: Record<string, unknown> = xReport
    mockApi({
      'GET /auth/me': ok(posCashier()),
      'GET /register-sessions/current': () => ok(report),
      'GET /register-sessions/ses-1': () => ok(report),
      'POST /register-sessions/ses-1/cash-movements': (init) => {
        moved = JSON.parse(String(init.body))
        report = { ...xReport, cash: { ...xReport.cash, cash_out: '300.00', safe_drops: '200.00', expected: '1450.00' } }
        return ok(report)
      },
    })
    renderRoutes(routes, '/cash-registers/sessions/ses-1')

    await user.click(await screen.findByRole('button', { name: 'Safe drop' }))
    const dialog = await screen.findByRole('dialog', { name: 'Safe drop' })
    await user.type(within(dialog).getByLabelText('Amount'), '200')
    await user.type(within(dialog).getByLabelText('Reason'), 'Drop at 3 pm')
    await user.click(within(dialog).getByRole('button', { name: 'Record safe drop' }))

    await waitFor(() => expect(moved).toEqual({ direction: 'out', amount: '200', reason: 'Drop at 3 pm', kind: 'safe_drop' }))
    expect(await screen.findByText('of which safe drops')).toBeInTheDocument()
    expect(screen.getByTestId('expected-cash')).toHaveTextContent('BDT 1,450.00')
  })

  it('lets a manager set blind close and the variance limit on a register', async () => {
    const user = userEvent.setup()
    let saved: unknown
    const register = { id: 'reg-1', code: 'REG-01', name: 'Counter 1', is_active: true, blind_close: false, variance_limit: null, branch: { id: 'b-1', code: 'MAIN', name: 'Main Branch' }, open_session: null }
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['branches.view', 'cash_registers.manage', 'cash_registers.view'] })),
      'GET /cash-registers': ok([register]),
      'GET /register-sessions/current': ok(null),
      'PUT /cash-registers/reg-1': (init) => {
        saved = JSON.parse(String(init.body))
        return ok({ ...register, blind_close: true, variance_limit: '50.00' })
      },
    })
    renderRoutes(routes, '/cash-registers')

    await user.click(await screen.findByRole('button', { name: 'Edit Counter 1' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit Counter 1' })
    await user.click(within(dialog).getByRole('switch', { name: 'Blind close (cashiers count without seeing the expected cash)' }))
    await user.type(within(dialog).getByLabelText('Variance needing a manager'), '50')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(saved).toEqual({ code: 'REG-01', name: 'Counter 1', is_active: true, blind_close: true, variance_limit: '50' }))
  })
})

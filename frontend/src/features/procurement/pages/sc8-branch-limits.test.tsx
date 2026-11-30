import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { useSessionStore } from '@/stores/session-store'
import { owner } from '@/features/procurement/test-data'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** SC8 §2 / §5: approval limits per branch on Purchasing → Settings. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const branch = (id: string, code: string, name: string) => ({ id, code, name, email: null, phone: null, address: null, timezone: null, is_active: true, allow_negative_stock: false, created_at: '2026-10-01T00:00:00Z', stores: [] })

beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))

describe('Branch limits', () => {
  it('shows each branch with its own or the default limits; edits, validates and resets one', async () => {
    const user = userEvent.setup()
    const base = { auto_approve_limit: '10000.00', manager_limit: '100000.00', require_po_approval: true, currency: 'BDT' }
    let limits = [{ branch_id: 'b-2', branch_name: 'North', auto_approve_limit: '5000.00', manager_limit: '50000.00' }]
    const calls: { method: string; branch: string; body?: unknown }[] = []
    const settings = () => ok({ ...base, branch_limits: limits })
    mockApi({
      'GET /auth/me': ok(owner()),
      'GET /branches': paged([branch('b-1', 'MAIN', 'Main Branch'), branch('b-2', 'NORTH', 'North')]),
      'GET /purchasing/approval-settings': settings,
      'PUT /purchasing/approval-settings/branches/b-1': (init) => {
        const body = JSON.parse(String(init.body))
        calls.push({ method: 'PUT', branch: 'b-1', body })
        limits = [...limits, { branch_id: 'b-1', branch_name: 'Main Branch', ...body }]
        return settings()
      },
      'DELETE /purchasing/approval-settings/branches/b-2': () => {
        calls.push({ method: 'DELETE', branch: 'b-2' })
        limits = limits.filter((l) => l.branch_id !== 'b-2')
        return settings()
      },
    })
    renderRoutes(routes, '/purchasing/settings')

    const card = (await screen.findByText('Branch limits')).closest('[data-slot="card"]') as HTMLElement
    const main = (await within(card).findByText('Main Branch')).closest('tr') as HTMLElement
    expect(main).toHaveTextContent('Organization default')
    expect(main).toHaveTextContent('BDT 10,000.00')
    const north = within(card).getByText('North').closest('tr') as HTMLElement
    expect(north).toHaveTextContent('BDT 5,000.00')
    expect(north).toHaveTextContent('BDT 50,000.00')
    expect(within(main).queryByRole('button', { name: /Reset/ })).not.toBeInTheDocument()

    // Main Branch gets its own limits; auto above manager is refused first.
    await user.click(within(main).getByRole('button', { name: 'Edit limits of Main Branch' }))
    const auto = within(card).getByLabelText('Auto-approve limit of Main Branch')
    const managerLimit = within(card).getByLabelText('Manager limit of Main Branch')
    expect(auto).toHaveValue('10000')
    await user.clear(auto)
    await user.type(auto, '20000')
    await user.clear(managerLimit)
    await user.type(managerLimit, '15000')
    await user.click(within(card).getByRole('button', { name: 'Save limits of Main Branch' }))
    expect(within(card).getByText('Must be at least the auto-approve limit.')).toBeInTheDocument()
    expect(calls).toHaveLength(0)

    await user.clear(managerLimit)
    await user.type(managerLimit, '80000')
    await user.click(within(card).getByRole('button', { name: 'Save limits of Main Branch' }))
    await waitFor(() => expect(calls[0]).toEqual({ method: 'PUT', branch: 'b-1', body: { auto_approve_limit: '20000', manager_limit: '80000' } }))
    const saved = (await within(card).findByText('Main Branch')).closest('tr') as HTMLElement
    await waitFor(() => expect(saved).toHaveTextContent('BDT 20,000.00'))
    expect(saved).not.toHaveTextContent('Organization default')

    // North goes back to the organization's limits.
    await user.click(within(card).getByRole('button', { name: "Reset North to the organization's limits" }))
    await waitFor(() => expect(calls[1]).toEqual({ method: 'DELETE', branch: 'b-2' }))
    await waitFor(() => expect(within(card).getByText('North').closest('tr')).toHaveTextContent('Organization default'))
  })
})

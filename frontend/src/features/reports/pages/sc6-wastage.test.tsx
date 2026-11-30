import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { registry, reportViewer, runMeta } from '@/features/reports/test-data'
import { useSessionStore } from '@/stores/session-store'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/* SC6 §4.6: the wastage report comes from the registry; its group-by choice renders and is sent. */

beforeEach(() => {
  useSessionStore.setState({ activeBranchId: 'b-1' })
})

const col = (key: string, label: string, type: string, cost = false) => ({ key, label, type, cost_sensitive: cost, sortable: true })
const wastageDefinition = {
  key: 'wastage', title: 'Wastage', description: 'Stock lost to damage, expiry, theft, stocktakes and transfers, at cost.',
  group: 'inventory', group_label: 'Inventory', permission: 'reports.view', financial: false, time_based: true, granularity: null, max_range_days: 1827,
  params: [
    { name: 'date_from', label: 'From', type: 'date', required: true },
    { name: 'date_to', label: 'To', type: 'date', required: true },
    { name: 'branch_id', label: 'Branch', type: 'entity', required: false, entity: 'branch' },
    { name: 'group_by', label: 'Group by', type: 'enum', required: false, default: 'reason', options: ['reason', 'product', 'category', 'store', 'month'].map((value) => ({ value, label: value[0]!.toUpperCase() + value.slice(1) })) },
  ],
  columns: [col('group', 'Group', 'text'), col('quantity', 'Quantity', 'quantity'), col('value', 'Value at cost', 'money', true), col('share', 'Share of total', 'percent', true)],
  default_sort: null, totals: true, paginated: true, omitted_columns: [],
}

const runCalls = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.map(([input]) => new URL(String(input), 'http://localhost')).filter((u) => u.pathname === '/api/v1/reports/wastage').map((u) => Object.fromEntries(u.searchParams))

describe('wastage report (SC6)', () => {
  it('shows losses by reason with the rejected-at-receiving row, and regroups by product', async () => {
    const u = userEvent.setup()
    const fetchMock = mockApi({
      'GET /auth/me': ok(reportViewer(['inventory.view', 'products.view_cost'])),
      'GET /reports': ok([...registry(), wastageDefinition]),
      'GET /reports/wastage': ok(
        [
          { group: 'Expiry', quantity: '12.000', value: '600.00', share: '60.00' },
          { group: 'Damage', quantity: '4.000', value: '400.00', share: '40.00' },
          { group: 'Rejected at receiving', quantity: '2.000', value: '90.00', share: null },
        ],
        runMeta({ totals: { quantity: '16.000', value: '1000.00', share: '100.00' }, columns: wastageDefinition.columns, params: { group_by: 'reason' } }),
      ),
    })
    renderRoutes(routes, '/reports/wastage?date_from=2026-11-01&date_to=2026-11-30')

    const table = await screen.findByRole('table', { name: 'Wastage' })
    expect(within(table).getByRole('row', { name: /Expiry/ })).toHaveTextContent('600.00')
    expect(within(table).getByRole('row', { name: /Rejected at receiving/ })).toHaveTextContent('90.00')
    expect(within(table).getByTestId('report-totals')).toHaveTextContent('1,000.00')
    const groupBy = screen.getByRole('combobox', { name: 'Group by' })
    expect(groupBy).toHaveTextContent('Reason')
    expect(runCalls(fetchMock).at(-1)).toMatchObject({ date_from: '2026-11-01', date_to: '2026-11-30', group_by: 'reason' })

    await u.click(groupBy)
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['Reason', 'Product', 'Category', 'Store', 'Month'])
    await u.click(screen.getByRole('option', { name: 'Product' }))
    await waitFor(() => expect(runCalls(fetchMock).at(-1)).toMatchObject({ group_by: 'product' }))
  })
})

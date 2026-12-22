import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { dashboardData, dashboardMeta, registry, reportViewer, runMeta } from '@/features/reports/test-data'
import { useSessionStore } from '@/stores/session-store'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** UI/UX review, module 9 (docs/audit/modules/reports-dashboard-ai-ui-ux-improvement.md): UX-RD-01 – UX-RD-04. */

beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))

const emptyRun = () => ok([], runMeta({ pagination: { current_page: 1, per_page: 25, total: 0, last_page: 1 }, totals: null }))

describe('UX-RD-01: find a report', () => {
  it('filters the catalogue by title or description and says when nothing matches', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(reportViewer()), 'GET /reports': ok(registry()) })
    renderRoutes(routes, '/reports')

    const find = await screen.findByRole('searchbox', { name: 'Find a report' })
    await user.type(find, 'reorder')
    // "Items at or below their reorder point." is Low stock's description.
    expect(screen.getByRole('link', { name: /Low stock/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Daily sales/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Sales' })).not.toBeInTheDocument()

    await user.clear(find)
    await user.type(find, 'DAILY')
    expect(screen.getByRole('link', { name: /Daily sales/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Low stock/ })).not.toBeInTheDocument()

    await user.clear(find)
    await user.type(find, 'zzz')
    expect(screen.getByText('No report matches “zzz”')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(find).toHaveValue('')
    expect(screen.getByRole('link', { name: /Daily sales/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Low stock/ })).toBeInTheDocument()
  })
})

describe('UX-RD-02: dashboard links keep the period', () => {
  it('opens the full product report on the dashboard period and branch', async () => {
    mockApi({ 'GET /auth/me': ok(reportViewer(['products.view_cost'])), 'GET /dashboard': ok(dashboardData(), dashboardMeta()) })
    renderRoutes(routes, '/dashboard?date_from=2026-10-01&date_to=2026-10-31&branch_id=b-2')

    const link = await screen.findByRole('link', { name: 'Full report' })
    const url = new URL(link.getAttribute('href') ?? '', 'http://localhost')
    expect(url.pathname).toBe('/reports/sales_by_product')
    expect(Object.fromEntries(url.searchParams)).toEqual({ date_from: '2026-10-01', date_to: '2026-10-31', branch_id: 'b-2' })
  })
})

describe('UX-RD-03: reset an empty report', () => {
  it('offers Reset filters when filters differ from the defaults, and returns to them', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(reportViewer()), 'GET /reports': ok(registry()), 'GET /reports/sales_daily': emptyRun })
    const { router } = renderRoutes(routes, '/reports/sales_daily?date_from=2026-11-01&date_to=2026-11-03&channel=online')

    expect(await screen.findByText('Nothing to report')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reset filters' }))
    await waitFor(() => expect(new URLSearchParams(router.state.location.search).get('channel')).toBe('all'))
    const query = new URLSearchParams(router.state.location.search)
    expect(query.get('date_from')).not.toBe('2026-11-01')
    expect(query.get('date_to')).not.toBe('2026-11-03')
    // At the defaults there is nothing to reset.
    expect(await screen.findByText('Nothing to report')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reset filters' })).not.toBeInTheDocument()
  })
})

describe('UX-RD-04: what a dashboard figure means', () => {
  it('opens the definition from a button, not only on hover', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(reportViewer(['products.view_cost'])), 'GET /dashboard': ok(dashboardData(), dashboardMeta()) })
    renderRoutes(routes, '/dashboard')

    const card = await screen.findByTestId('kpi-total_sales')
    await user.click(within(card).getByRole('button', { name: 'What Net sales means' }))
    expect(await screen.findByTestId('kpi-hint-total_sales')).toHaveTextContent('POS and delivered online orders, after discounts and returns, excluding tax.')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByTestId('kpi-hint-total_sales')).not.toBeInTheDocument())
  })
})

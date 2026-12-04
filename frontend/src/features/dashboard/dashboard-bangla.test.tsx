import { screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { dashboardData, dashboardMeta, reportViewer } from '@/features/reports/test-data'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { useSessionStore } from '@/stores/session-store'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3a: the dashboard's KPIs, charts, low stock and recent transactions in Bangla. */

const manager = () => reportViewer(['products.view_cost', 'purchases.view', 'sales.view', 'web_orders.view', 'reports.financial'])

beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))
afterEach(() => resetAdminLocale())

describe('Dashboard in Bangla (BN3a)', () => {
  it('shows the figures in Bangla with no English left', async () => {
    await setAdminLocale('bn')
    mockApi({ 'GET /auth/me': ok(manager()), 'GET /dashboard': ok(dashboardData(), dashboardMeta()) })
    renderRoutes(routes, '/dashboard')

    const sales = await screen.findByTestId('kpi-total_sales')
    expect(sales).toHaveTextContent('নিট বিক্রি')
    expect(sales).toHaveTextContent('+25%আগের সময়ের তুলনায়')
    expect(screen.getByTestId('kpi-today_revenue')).toHaveTextContent('গতকালের তুলনায়')
    expect(screen.getByRole('heading', { name: 'চ্যানেলভিত্তিক বিক্রি' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'কম স্টক' })).toBeInTheDocument()
    expect(screen.getByText('14টি পণ্য রিঅর্ডার পয়েন্টে বা তার নিচে।')).toBeInTheDocument()
    const recent = screen.getByRole('list', { name: 'সাম্প্রতিক লেনদেন' })
    expect(within(recent).getByRole('link', { name: 'POS বিক্রি INV-MAIN-000007' })).toBeInTheDocument()
    expect(within(recent).getByText(/ডেলিভারি হয়েছে/)).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('shows a refused period in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({ 'GET /auth/me': ok(manager()), 'GET /dashboard': fail(422, 'RANGE_TOO_LARGE', 'Reports can cover at most five years (1827 days); this range has 2000.', { max_days: 1827, days: 2000 }) })
    renderRoutes(routes, '/dashboard')

    expect(await screen.findByRole('alert')).toHaveTextContent(bn['errors.RANGE_TOO_LARGE'].replace('{max_days}', '1827').replace('{days}', '2000'))
  })
})

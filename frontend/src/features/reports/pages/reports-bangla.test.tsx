import { screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { dailyRows, pnlLines, registry, reportViewer, runMeta } from '@/features/reports/test-data'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { useSessionStore } from '@/stores/session-store'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3a: the server's English report registry shown in Bangla by key (titles, filters, columns, statement lines). */

beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))
afterEach(() => resetAdminLocale())

describe('Reports in Bangla (BN3a)', () => {
  it('lists the catalog in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({ 'GET /auth/me': ok(reportViewer(['reports.financial'])), 'GET /reports': ok(registry()) })
    renderRoutes(routes, '/reports')

    const sales = await screen.findByRole('region', { name: 'বিক্রি' })
    expect(within(sales).getByRole('link', { name: /দৈনিক বিক্রি/ })).toHaveAttribute('href', '/reports/sales_daily')
    expect(within(sales).getByRole('link', { name: /পণ্যভিত্তিক বিক্রি/ })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'হিসাব' })).getByRole('link', { name: /লাভ-ক্ষতি/ })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('runs a report with Bangla filters, columns and totals', async () => {
    await setAdminLocale('bn')
    mockApi({
      'GET /auth/me': ok(reportViewer(['products.view_cost'])),
      'GET /reports': ok(registry()),
      'GET /reports/sales_daily': ok(dailyRows(), runMeta()),
    })
    renderRoutes(routes, '/reports/sales_daily?date_from=2026-11-01&date_to=2026-11-03')

    expect(await screen.findByRole('heading', { name: 'দৈনিক বিক্রি' })).toBeInTheDocument()
    const table = await screen.findByRole('table', { name: 'দৈনিক বিক্রি' })
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent?.replace(/,.*$/, ''))).toEqual(['তারিখ', 'অর্ডার', 'মোট বিক্রি', 'নিট বিক্রি', 'পণ্যের খরচ', 'মোট লাভ'])
    expect(screen.getByTestId('report-totals')).toHaveTextContent('মোট')
    expect(screen.getByLabelText('চ্যানেল')).toHaveTextContent('সব চ্যানেল')
    expect(screen.getByLabelText('সময়')).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('shows the profit and loss statement lines in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({
      'GET /auth/me': ok(reportViewer(['reports.financial'])),
      'GET /reports': ok(registry()),
      'GET /reports/profit_and_loss': ok(pnlLines(), runMeta({ pagination: null, totals: null, previous_period: { date_from: '2026-10-25', date_to: '2026-10-31' } })),
    })
    renderRoutes(routes, '/reports/profit_and_loss?date_from=2026-11-01&date_to=2026-11-07')

    const statement = await screen.findByTestId('pnl-statement')
    for (const line of ['আয়', 'মোট বিক্রি', 'নিট বিক্রি', 'বিক্রিত পণ্যের খরচ', 'পরিচালন খরচ', 'নিট লাভ']) expect(within(statement).getByRole('rowheader', { name: line })).toBeInTheDocument()
    // An expense category is data.
    expect(within(statement).getByRole('rowheader', { name: 'Rent' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('shows a refused period in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({
      'GET /auth/me': ok(reportViewer()),
      'GET /reports': ok(registry()),
      'GET /reports/sales_daily': fail(422, 'RANGE_TOO_LARGE', 'Daily figures can cover at most 366 days; this range has 400.', { max_days: 366, days: 400 }),
    })
    renderRoutes(routes, '/reports/sales_daily?date_from=2026-01-01&date_to=2026-02-01')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('এই রিপোর্টের জন্য সময়টা বেশি লম্বা')
    expect(alert).toHaveTextContent(bn['errors.RANGE_TOO_LARGE'].replace('{max_days}', '366').replace('{days}', '400'))
  })
})

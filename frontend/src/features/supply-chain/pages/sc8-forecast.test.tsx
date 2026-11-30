import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { forecastExplanation } from '@/features/supply-chain/forecast'
import { useSessionStore } from '@/stores/session-store'
import { branchesWithStores, makeCurrentUser, STOCK_MANAGER_PERMISSIONS } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** SC8 §1 / §5: the seasonal reorder forecast, its settings and demand events. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const manager = () => makeCurrentUser({ permissions: [...STOCK_MANAGER_PERMISSIONS, 'inventory.manage', 'purchases.settings'] })

const seasonal = { method_used: 'seasonal', recent_avg: '2.0000', last_year_avg: '3.0000', trend: '1.2000', seasonal_avg: '3.6000', event_uplift_percent: '40.00', avg_daily: '3.9200' }
const recent = { method_used: 'recent', recent_avg: '1.5000', last_year_avg: null, trend: null, seasonal_avg: null, event_uplift_percent: '0.00', avg_daily: '1.5000' }

const row = (id: string, name: string, forecast: unknown) => ({
  variant: { id, sku: id.toUpperCase(), product_name: name, variant_name: null, unit: 'pcs', allow_decimal: false },
  on_hand: '4.000', on_order: '0.000', in_transit: '0.000', avg_daily: (forecast as { avg_daily: string }).avg_daily, reorder_point: '10.000', target: '45.000',
  suggested_purchase: '12.000', suggested_transfer: '0.000', supplier: null, unit_cost: null, lead_time_days: 7, reason: 'velocity', days_of_cover: '1.0',
  pack_size: null, min_order_qty: null, forecast,
})

describe('Reorder forecast', () => {
  beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))

  it('explains the forecast in a popover and badges rows lifted by an event', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /branches': paged(branchesWithStores()),
      'GET /suppliers': paged([]),
      'GET /purchasing/reorder-suggestions': paged([row('v-1', 'Vermicelli 200g', seasonal), row('v-2', 'Bath Soap', recent)]),
    })
    renderRoutes(routes, '/purchasing/reorder')

    const lifted = (await screen.findByText('Vermicelli 200g')).closest('tr') as HTMLElement
    expect(within(lifted).getByText('Event +40 %')).toBeInTheDocument()
    const plain = screen.getByText('Bath Soap').closest('tr') as HTMLElement
    expect(within(plain).queryByText(/^Event/)).not.toBeInTheDocument()

    await user.click(within(lifted).getByRole('button', { name: 'Forecast of Vermicelli 200g' }))
    const popover = await screen.findByRole('dialog', { name: 'Forecast of Vermicelli 200g' })
    expect(popover).toHaveTextContent('MethodSeasonal')
    expect(popover).toHaveTextContent('Recent / day2')
    expect(popover).toHaveTextContent('Last year / day3')
    expect(popover).toHaveTextContent('Trend×1.2')
    expect(popover).toHaveTextContent('Event uplift40 %')
    expect(popover).toHaveTextContent('Final / day3.92')
    expect(popover).toHaveTextContent('This year is selling ×1.2 of last year, so the season points to 3.6 pcs a day.')
    expect(popover).toHaveTextContent('Demand events change the days ordered for by +40 % on average.')
  })

  it('says when it fell back to recent sales', () => {
    expect(forecastExplanation(recent as never, 'pcs')).toEqual([
      'Based on recent sales: 1.5 pcs a day.',
      'No sales history for the same weeks last year (or the seasonal forecast is off).',
      'Planned: 1.5 pcs a day.',
    ])
  })
})

describe('Replenishment settings — forecast', () => {
  it('saves the forecast method and the trend limits, checking the bounds', async () => {
    const user = userEvent.setup()
    let patched: Record<string, unknown> | undefined
    const settings = { source_store_id: null, source_store: null, coverage_days: 14, velocity_days: 30, safety_days: 3, forecast_method: 'seasonal', trend_min: '0.50', trend_max: '2.00' }
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /branches': paged(branchesWithStores()),
      'GET /inventory/replenishment-settings': ok(settings),
      'PATCH /inventory/replenishment-settings': (init) => {
        patched = JSON.parse(String(init.body))
        return ok({ ...settings, ...patched })
      },
    })
    renderRoutes(routes, '/inventory/settings')

    expect(await screen.findByLabelText('Trend at least (×)')).toHaveValue('0.5')
    expect(screen.getByRole('combobox', { name: 'Forecast method' })).toHaveTextContent('Seasonal')
    await user.click(screen.getByRole('combobox', { name: 'Forecast method' }))
    await user.click(await screen.findByRole('option', { name: 'Recent sales' }))
    const max = screen.getByLabelText('Trend at most (×)')
    await user.clear(max)
    await user.type(max, '0.8')
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(await screen.findByText('From 1 to 10.')).toBeInTheDocument()
    expect(patched).toBeUndefined()

    await user.clear(max)
    await user.type(max, '1.5')
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    await waitFor(() => expect(patched).toMatchObject({ forecast_method: 'recent', trend_min: '0.5', trend_max: '1.5' }))
  })
})

const ramadan = { id: 'ev-1', name: 'Ramadan', starts_on: '2027-02-08', ends_on: '2027-03-09', uplift_percent: '40.00', category_ids: null, notes: null }
const categories = [
  { id: 'c-1', parent_id: null, name: 'Grocery', description: null, sort_order: 0, is_active: true },
  { id: 'c-2', parent_id: null, name: 'Clothing', description: null, sort_order: 1, is_active: true },
]

describe('Demand events page', () => {
  it('lists, adds with a preset and chosen categories, edits and deletes events', async () => {
    const user = userEvent.setup()
    let events = [ramadan]
    const sent: { method: string; path: string; body?: unknown }[] = []
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /categories': ok(categories),
      'GET /purchasing/demand-events': () => paged(events),
      'POST /purchasing/demand-events': (init) => {
        const body = JSON.parse(String(init.body))
        sent.push({ method: 'POST', path: '', body })
        events = [...events, { id: 'ev-2', ...body, categories: [{ id: 'c-2', name: 'Clothing' }] }]
        return ok({ id: 'ev-2', ...body })
      },
      'PUT /purchasing/demand-events/ev-1': (init) => {
        const body = JSON.parse(String(init.body))
        sent.push({ method: 'PUT', path: 'ev-1', body })
        events = events.map((e) => (e.id === 'ev-1' ? { ...e, ...body } : e))
        return ok({ ...ramadan, ...body })
      },
      'DELETE /purchasing/demand-events/ev-2': () => {
        sent.push({ method: 'DELETE', path: 'ev-2' })
        events = events.filter((e) => e.id !== 'ev-2')
        return { status: 204 }
      },
    })
    renderRoutes(routes, '/purchasing/demand-events')

    const first = (await screen.findByText('Ramadan')).closest('tr') as HTMLElement
    expect(first).toHaveTextContent('2027-02-08 – 2027-03-09')
    expect(first).toHaveTextContent('+40 %')
    expect(first).toHaveTextContent('All')
    expect(screen.getByRole('link', { name: 'Demand events' })).toHaveAttribute('aria-current', 'page')

    // Add: a preset name, dates, uplift and one category.
    await user.click(screen.getByRole('button', { name: 'Add event' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add demand event' })
    await user.click(within(dialog).getByRole('button', { name: 'Eid-ul-Fitr' }))
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Eid-ul-Fitr')
    await user.type(within(dialog).getByLabelText('Starts on'), '2027-03-08')
    await user.type(within(dialog).getByLabelText('Ends on'), '2027-03-01')
    await user.type(within(dialog).getByLabelText('Uplift (%)'), '600')
    await user.click(within(dialog).getByRole('switch', { name: 'All categories' }))
    await user.click(within(dialog).getByRole('button', { name: 'Add event' }))
    expect(await within(dialog).findByText('On or after the start.')).toBeInTheDocument()
    expect(within(dialog).getByText('A percentage from −90 to 500.')).toBeInTheDocument()
    expect(within(dialog).getByText('Choose at least one category.')).toBeInTheDocument()
    expect(sent).toHaveLength(0)

    const ends = within(dialog).getByLabelText('Ends on')
    await user.clear(ends)
    await user.type(ends, '2027-03-12')
    const uplift = within(dialog).getByLabelText('Uplift (%)')
    await user.clear(uplift)
    await user.type(uplift, '80')
    await user.click(within(dialog).getByRole('checkbox', { name: 'Clothing' }))
    await user.click(within(dialog).getByRole('button', { name: 'Add event' }))
    await waitFor(() => expect(sent[0]).toEqual({
      method: 'POST', path: '', body: { name: 'Eid-ul-Fitr', starts_on: '2027-03-08', ends_on: '2027-03-12', uplift_percent: '80', category_ids: ['c-2'], notes: null },
    }))
    const added = (await screen.findByText('Eid-ul-Fitr')).closest('tr') as HTMLElement
    expect(added).toHaveTextContent('Clothing')

    // Edit: lower Ramadan's uplift.
    await user.click(screen.getByRole('button', { name: 'Edit Ramadan' }))
    const edit = await screen.findByRole('dialog', { name: 'Edit Ramadan' })
    const editUplift = within(edit).getByLabelText('Uplift (%)')
    expect(editUplift).toHaveValue('40')
    await user.clear(editUplift)
    await user.type(editUplift, '-10')
    await user.click(within(edit).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(sent[1]).toMatchObject({ method: 'PUT', path: 'ev-1', body: { uplift_percent: '-10', category_ids: null } }))

    // Delete the new one.
    await user.click(screen.getByRole('button', { name: 'Delete Eid-ul-Fitr' }))
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(sent[2]).toEqual({ method: 'DELETE', path: 'ev-2' }))
    await waitFor(() => expect(screen.queryByText('Eid-ul-Fitr')).not.toBeInTheDocument())
  })

  it('is read-only without purchases.settings', async () => {
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['branches.view', 'purchases.view'] })),
      'GET /categories': ok(categories),
      'GET /purchasing/demand-events': paged([ramadan]),
    })
    renderRoutes(routes, '/purchasing/demand-events')

    expect(await screen.findByText('Ramadan')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add event' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit Ramadan' })).not.toBeInTheDocument()
  })
})

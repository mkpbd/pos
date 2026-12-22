import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { branchesWithStores, stockManager } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

// UX-IN-01 – UX-IN-05: the inventory UI/UX review (docs/audit/modules/inventory-ui-ux-improvement.md).

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const store = (id: string, name: string) => ({ id, code: id.toUpperCase(), name, branch_id: 'b-1', branch_name: 'Main Branch' })
const soap = {
  id: 'p-2', name: 'Soap', type: 'standard', track_stock: true, track_batches: false, is_active: true,
  unit: { id: 'un-1', name: 'Piece', code: 'pcs', allow_decimal: false }, tax_rate: null,
  variants: [{ id: 'v-2', name: null, sku: 'SOAP-1', option_values: {}, is_active: true, purchase_price: '18.5000' }],
}
const soapRef = { id: 'v-2', product_id: 'p-2', product_name: 'Soap', variant_name: null, sku: 'SOAP-1', unit_code: 'pcs', track_batches: false, allow_decimal: false }
const formApi = {
  'GET /auth/me': ok(stockManager()),
  'GET /branches': paged(branchesWithStores()),
  'GET /products': ok([soap]),
}

async function chooseStore(user: ReturnType<typeof userEvent.setup>, label = 'Store') {
  await user.click(await screen.findByRole('combobox', { name: label }))
  await user.click(await screen.findByRole('option', { name: 'Shop floor (FLOOR)' }))
}

describe('the adjustment reason is chosen, never preselected (UX-IN-01)', () => {
  it('will not post found stock until a reason is chosen, then posts the chosen one', async () => {
    const user = userEvent.setup()
    let posted: Record<string, unknown> | undefined
    mockApi({
      ...formApi,
      'POST /inventory/adjustments': (init) => {
        posted = JSON.parse(String(init.body))
        return ok({ id: 'a-1', number: 'ADJ-000001', reason: 'correction', store: store('s-1', 'Shop floor'), lines_count: 1, created_at: '2026-12-22T09:00:00Z' })
      },
      'GET /inventory/adjustments': paged([]),
    })
    const { router } = renderRoutes(routes, '/inventory/adjustments/new')

    expect(await screen.findByText('Fields marked * are required.')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Reason' })).toHaveTextContent('Choose a reason')
    await chooseStore(user)
    await user.click(screen.getByRole('combobox', { name: 'Product of line 1' }))
    await user.type(screen.getByPlaceholderText('Name, SKU or barcode'), 'soap')
    await user.click(await screen.findByRole('option', { name: /Soap/ }))
    await user.type(screen.getByLabelText('Quantity of line 1'), '5')

    await user.click(screen.getByRole('button', { name: 'Post adjustment' }))
    expect(await screen.findByText('Choose a reason.')).toBeInTheDocument()
    expect(posted).toBeUndefined()

    await user.click(screen.getByRole('combobox', { name: 'Reason' }))
    await user.click(await screen.findByRole('option', { name: 'Correction' }))
    await user.click(screen.getByRole('button', { name: 'Post adjustment' }))
    // Posting leaves without the unsaved-work question.
    await waitFor(() => expect(router.state.location.pathname).toBe('/inventory/adjustments'))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(posted).toMatchObject({ store_id: 's-1', reason: 'correction', lines: [{ variant_id: 'v-2', quantity: '5' }] })
  })
})

describe('stock forms ask before losing typed work (UX-IN-02)', () => {
  it('asks before leaving a typed adjustment; Cancel in the question keeps it', async () => {
    const user = userEvent.setup()
    mockApi({ ...formApi, 'GET /inventory/adjustments': paged([]) })
    const { router } = renderRoutes(routes, '/inventory/adjustments/new')

    await user.type(await screen.findByLabelText('Note'), 'Shelf 4 recount')
    await user.click(screen.getByRole('link', { name: 'Back to adjustments' }))
    let dialog = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/inventory/adjustments/new')
    expect(screen.getByLabelText('Note')).toHaveValue('Shelf 4 recount')

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    dialog = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(dialog).getByRole('button', { name: 'Leave anyway' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/inventory/adjustments'))
  })

  it.each([
    ['/inventory/transfers/new', 'From store'],
    ['/inventory/transfers/request', 'From store'],
  ])('marks the stores of %s required and asks before leaving it', async (path) => {
    const user = userEvent.setup()
    mockApi({ ...formApi, 'GET /inventory/transfers': paged([]), 'GET /inventory/transfers/source-stores': ok([]) })
    const { router } = renderRoutes(routes, path)

    expect(await screen.findByText('Fields marked * are required.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Note'), 'For the weekend')
    await user.click(screen.getByRole('link', { name: 'Back to transfers' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(dialog).getByRole('button', { name: 'Leave anyway' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/inventory/transfers'))
  })
})

describe('stock history and movement filters (UX-IN-03)', () => {
  it('opens a stock row’s history filtered, filters by type, and Back returns to the same stock search', async () => {
    const user = userEvent.setup()
    const asked: URLSearchParams[] = []
    const movement = {
      id: 'm-1', type: 'adjustment_in', store: store('s-1', 'Shop floor'), variant: soapRef, batch: null, quantity: '5.000', unit_cost: null,
      balance_after: '50.000', reference: { type: 'stock_adjustment', id: 'a-1', number: 'ADJ-000001' }, created_at: '2026-12-22T09:00:00Z',
    }
    mockApi({
      ...formApi,
      'GET /inventory/stock': paged([{ store: store('s-1', 'Shop floor'), variant: soapRef, quantity: '50.000', reorder_level: '0', is_low: false, value: null, updated_at: null }]),
      'GET /inventory/movements': (_init, url) => {
        asked.push(url.searchParams)
        return paged(url.searchParams.get('type') === 'transfer_out' ? [] : [movement])
      },
    })
    const { router } = renderRoutes(routes, '/inventory')

    await user.type(await screen.findByLabelText('Search stock'), 'soap')
    await waitFor(() => expect(router.state.location.search).toBe('?q=soap'))
    await user.click(await screen.findByRole('link', { name: 'Movement history of Soap' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/inventory/movements'))
    await waitFor(() => expect(asked.at(-1)?.get('variant_id')).toBe('v-2'))
    expect(asked.at(-1)?.get('store_id')).toBe('s-1')
    // The product filter names the product from the rows (the link only carries its id).
    expect(await screen.findByRole('combobox', { name: 'Product' })).toHaveTextContent('Soap')

    await user.click(screen.getByRole('combobox', { name: 'Type' }))
    await user.click(await screen.findByRole('option', { name: 'Transfer out' }))
    await waitFor(() => expect(asked.at(-1)?.get('type')).toBe('transfer_out'))
    expect(await screen.findByText('Nothing matches these filters')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => expect(router.state.location.search).toBe(''))
    expect(asked.at(-1)?.has('variant_id')).toBe(false)

    await act(() => router.navigate(-1))
    await waitFor(() => expect(router.state.location.pathname).toBe('/inventory'))
    expect(await screen.findByLabelText('Search stock')).toHaveValue('soap')
  })

  it('asks the server with dates from the address', async () => {
    let asked: URLSearchParams | undefined
    mockApi({
      ...formApi,
      'GET /inventory/movements': (_init, url) => {
        asked = url.searchParams
        return paged([])
      },
    })
    renderRoutes(routes, '/inventory/movements?from=2026-12-01&to=2026-12-07')

    expect(await screen.findByLabelText('From date')).toHaveValue('2026-12-01')
    expect(screen.getByLabelText('To date')).toHaveValue('2026-12-07')
    await waitFor(() => expect(asked?.get('from')).toBe('2026-12-01'))
    expect(asked?.get('to')).toBe('2026-12-07')
  })
})

describe('adjustments and transfers keep their filters (UX-IN-04)', () => {
  it('filters adjustments by reason from the address, and clears the filters', async () => {
    const user = userEvent.setup()
    const asked: URLSearchParams[] = []
    mockApi({
      ...formApi,
      'GET /inventory/adjustments': (_init, url) => {
        asked.push(url.searchParams)
        return paged([])
      },
    })
    const { router } = renderRoutes(routes, '/inventory/adjustments?reason=damage')

    expect(await screen.findByText('Nothing matches these filters')).toBeInTheDocument()
    expect(asked.some((q) => q.get('reason') === 'damage')).toBe(true)
    expect(screen.getAllByRole('combobox', { name: 'Reason' })[0]).toHaveTextContent('Damage')

    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => expect(router.state.location.search).toBe(''))
    expect(await screen.findByText('No adjustments yet')).toBeInTheDocument()
  })

  it('splits transfers into incoming and outgoing, kept in the address', async () => {
    const user = userEvent.setup()
    const asked: URLSearchParams[] = []
    mockApi({
      ...formApi,
      'GET /inventory/transfers': (_init, url) => {
        asked.push(url.searchParams)
        return paged([])
      },
    })
    const { router } = renderRoutes(routes, '/inventory/transfers')

    await user.click(await screen.findByRole('combobox', { name: 'Direction' }))
    await user.click(await screen.findByRole('option', { name: 'Incoming' }))
    await waitFor(() => expect(asked.at(-1)?.get('direction')).toBe('incoming'))
    expect(router.state.location.search).toBe('?direction=incoming')
    expect(await screen.findByText('Nothing matches these filters')).toBeInTheDocument()
  })
})

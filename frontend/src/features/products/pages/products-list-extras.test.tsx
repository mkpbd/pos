import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { Product } from '@/features/products/api'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

const toastSuccess = vi.hoisted(() => vi.fn())
const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: toastSuccess, error: toastError, message: vi.fn() }) }
})

beforeEach(() => {
  toastSuccess.mockReset()
  toastError.mockReset()
})

/** The products list's stock alerts (counts that filter) and "Archive selected". */

const unit = { id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false }
const product = (id: string, name: string): Product => ({
  id, name, description: null, type: 'standard', category: null, brand: null, unit, tax_rate: null,
  track_stock: true, track_batches: false, track_serials: false, max_discount_percent: null, options: null, is_active: true, archived_at: null,
  variants: [{ id: `v-${id}`, sku: `SKU-${id}`, name: null, option_values: {}, purchase_price: '18.50', selling_price: '25.00', wholesale_price: null, reorder_level: '0.000', barcodes: [], is_active: true }],
  images: [],
})
const manager = () => makeCurrentUser({ permissions: ['products.view', 'products.manage', 'products.view_cost', 'inventory.view'] })
const total = (n: number) => ({ pagination: { current_page: 1, per_page: 1, total: n, last_page: Math.max(1, n) } })
const page = (items: Product[]) => ({ pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })

describe('products list extras', () => {
  it('counts low and out-of-stock products for the other filters, and a click filters by it', async () => {
    const user = userEvent.setup()
    const counts: Record<string, string>[] = []
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /categories': ok([]),
      'GET /brands': ok([{ id: 'b-1', name: 'Fresh', is_active: true }]),
      'GET /products': (_init, url) => {
        const query = Object.fromEntries(url.searchParams)
        if (query.per_page === '1') {
          counts.push(query)
          return ok([], total(query.stock === 'low' ? 3 : 1))
        }
        return ok([product('p-1', 'Tea')], page([product('p-1', 'Tea')]))
      },
    })
    const { router } = renderRoutes(routes, '/products?brand=b-1')

    const alerts = await screen.findByRole('group', { name: 'Stock alerts' })
    const low = await within(alerts).findByRole('button', { name: '3 low on stock' })
    expect(within(alerts).getByRole('button', { name: '1 out of stock' })).toHaveAttribute('aria-pressed', 'false')
    // Counted within the brand filter, without a stock filter of their own besides low/out.
    expect(counts).toEqual(expect.arrayContaining([expect.objectContaining({ brand_id: 'b-1', stock: 'low' }), expect.objectContaining({ brand_id: 'b-1', stock: 'out' })]))

    await user.click(low)
    await waitFor(() => expect(router.state.location.search).toBe('?brand=b-1&stock=low'))
    expect(within(screen.getByRole('group', { name: 'Stock alerts' })).getByRole('button', { name: '3 low on stock' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('archives the selected products together after asking', async () => {
    const user = userEvent.setup()
    let sent: unknown
    const items = [product('p-1', 'Tea'), product('p-2', 'Coffee'), product('p-3', 'Sugar')]
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /categories': ok([]),
      'GET /brands': ok([]),
      'GET /products': (_init, url) => (url.searchParams.get('per_page') === '1' ? ok([], total(0)) : ok(items, page(items))),
      'POST /products/bulk-archive': (init) => {
        sent = JSON.parse(String(init.body))
        return ok({ archived: 2 })
      },
    })
    renderRoutes(routes, '/products')

    await user.click(await screen.findByRole('checkbox', { name: /Tea/ }))
    await user.click(screen.getByRole('checkbox', { name: /Coffee/ }))
    const bar = screen.getByRole('region', { name: 'Bulk actions' })
    await user.click(within(bar).getByRole('button', { name: 'Archive selected' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('Archive 2 products?')
    expect(dialog).toHaveTextContent('restore them from Archived')
    await user.click(within(dialog).getByRole('button', { name: 'Archive' }))

    await waitFor(() => expect(sent).toEqual({ product_ids: ['p-1', 'p-2'] }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('2 products archived.'))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Bulk actions' })).not.toBeInTheDocument())
  })

  it('keeps the selection and says why when the server refuses', async () => {
    const user = userEvent.setup()
    const items = [product('p-1', 'Tea')]
    const GONE = 'Some of the chosen products no longer exist or are archived already. Reload the list and try again.'
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /categories': ok([]),
      'GET /brands': ok([]),
      'GET /products': (_init, url) => (url.searchParams.get('per_page') === '1' ? ok([], total(0)) : ok(items, page(items))),
      'POST /products/bulk-archive': fail(422, 'VALIDATION_FAILED', GONE, { product_ids: [GONE] }),
    })
    renderRoutes(routes, '/products')

    await user.click(await screen.findByRole('checkbox', { name: /Tea/ }))
    await user.click(within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: 'Archive selected' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Archive' }))
    await waitFor(() => expect(toastError).toHaveBeenCalled())
    expect(screen.getByRole('region', { name: 'Bulk actions' })).toHaveTextContent('1 selected')
  })
})

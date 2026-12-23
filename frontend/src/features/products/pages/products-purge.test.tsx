import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { Product } from '@/features/products/api'
import { catalogManager } from '@/test/fixtures'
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

/** PD1: archive (soft delete) and delete permanently (hard delete) on the products list and editor. */

const unit = { id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false }
const product = (id: string, name: string, archived = false): Product => ({
  id, name, description: null, type: 'standard', category: null, brand: null, unit, tax_rate: null,
  track_stock: true, track_batches: false, track_serials: false, max_discount_percent: null, options: null, is_active: true,
  archived_at: archived ? '2026-12-01T10:00:00+06:00' : null,
  variants: [{ id: `v-${id}`, sku: `SKU-${id}`, name: null, option_values: {}, purchase_price: '18.50', selling_price: '25.00', wholesale_price: null, reorder_level: '0.000', barcodes: [], is_active: true }],
  images: [],
})
const HISTORY = 'This product has sales, orders, purchases, stock or other records, so it cannot be deleted for good. Archive it instead.'
const page = { pagination: { current_page: 1, per_page: 25, total: 2, last_page: 1 } }

describe('deleting a product permanently (PD1)', () => {
  it('deletes an archived product after asking, and explains up front one that cannot go', async () => {
    const user = userEvent.setup()
    const deleted: string[] = []
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      'GET /categories': ok([]),
      'GET /brands': ok([]),
      'GET /products': ok([product('p-1', 'Old Chips', true), product('p-2', 'Old Juice', true)], page),
      'DELETE /products/p-1/permanent': () => {
        deleted.push('p-1')
        return { status: 204, body: null }
      },
      'GET /products/p-1/permanent': ok({ deletable: true, reason: null }),
      'GET /products/p-2/permanent': ok({ deletable: false, reason: 'sales' }),
      'DELETE /products/p-2/permanent': () => {
        deleted.push('p-2')
        return fail(409, 'PRODUCT_HAS_HISTORY', HISTORY)
      },
    })
    renderRoutes(routes, '/products?status=archived')

    await user.click(await screen.findByRole('button', { name: 'Delete permanently: Old Chips' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('Delete Old Chips permanently?')
    expect(dialog).toHaveTextContent('cannot be restored')
    await user.click(within(dialog).getByRole('button', { name: 'Delete permanently' }))
    await waitFor(() => expect(deleted).toEqual(['p-1']))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Old Chips deleted permanently.'))

    // One with sales is explained before anyone confirms: no delete button, nothing sent.
    await user.click(screen.getByRole('button', { name: 'Delete permanently: Old Juice' }))
    const blocked = await screen.findByRole('alertdialog')
    expect(await within(blocked).findByText(/It has been sold at the till/)).toBeInTheDocument()
    expect(blocked).toHaveTextContent('Old Juice cannot be deleted for good')
    expect(blocked).toHaveTextContent('It is archived already')
    expect(within(blocked).queryByRole('button', { name: 'Delete permanently' })).not.toBeInTheDocument()
    await user.click(within(blocked).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(deleted).toEqual(['p-1'])
    expect(toastError).not.toHaveBeenCalled()
  })

  it('still shows the refusal when the records appear between the check and the click', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      'GET /categories': ok([]),
      'GET /brands': ok([]),
      'GET /products': ok([product('p-2', 'Old Juice', true)], page),
      'GET /products/p-2/permanent': ok({ deletable: true, reason: null }),
      'DELETE /products/p-2/permanent': fail(409, 'PRODUCT_HAS_HISTORY', HISTORY),
    })
    renderRoutes(routes, '/products?status=archived')

    await user.click(await screen.findByRole('button', { name: 'Delete permanently: Old Juice' }))
    const dialog = await screen.findByRole('alertdialog')
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Delete permanently' })).toBeEnabled())
    await user.click(within(dialog).getByRole('button', { name: 'Delete permanently' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(HISTORY))
  })

  it('offers both Archive and Delete permanently in the editor', async () => {
    const user = userEvent.setup()
    const calls: string[] = []
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      'GET /categories': ok([]),
      'GET /brands': ok([]),
      'GET /units': ok([unit]),
      'GET /tax-rates': ok([]),
      'GET /products/p-1': ok(product('p-1', 'Fresh Chips')),
      'GET /products': ok([], page),
      'GET /products/p-1/permanent': ok({ deletable: true, reason: null }),
      'DELETE /products/p-1/permanent': () => {
        calls.push('permanent')
        return { status: 204, body: null }
      },
    })
    const { router } = renderRoutes(routes, '/products/p-1')

    // PE1: both sit in the header's "More actions" menu.
    await user.click(await screen.findByRole('button', { name: 'More actions' }))
    expect(await screen.findByRole('menuitem', { name: 'Archive' })).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: 'Delete permanently' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('Delete Fresh Chips permanently?')
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Delete permanently' })).toBeEnabled())
    await user.click(within(dialog).getByRole('button', { name: 'Delete permanently' }))
    await waitFor(() => expect(calls).toEqual(['permanent']))
    await waitFor(() => expect(router.state.location.pathname).toBe('/products'))
  })

  it('offers Archive instead in the editor when the product has stock records', async () => {
    const user = userEvent.setup()
    const calls: string[] = []
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      'GET /categories': ok([]),
      'GET /brands': ok([]),
      'GET /units': ok([unit]),
      'GET /tax-rates': ok([]),
      'GET /products/p-1': ok(product('p-1', 'Rice 5kg')),
      'GET /products': ok([], page),
      'GET /products/p-1/permanent': ok({ deletable: false, reason: 'stock' }),
      'DELETE /products/p-1/permanent': () => {
        calls.push('permanent')
        return { status: 204, body: null }
      },
      'DELETE /products/p-1': () => {
        calls.push('archive')
        return { status: 204, body: null }
      },
    })
    renderRoutes(routes, '/products/p-1')

    await user.click(await screen.findByRole('button', { name: 'More actions' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Delete permanently' }))
    const blocked = await screen.findByRole('alertdialog')
    expect(await within(blocked).findByText(/It has stock records/)).toBeInTheDocument()
    expect(blocked).toHaveTextContent('Archive it instead')
    await user.click(within(blocked).getByRole('button', { name: 'Archive instead' }))

    // The usual archive question follows; nothing is deleted for good.
    const archive = await screen.findByRole('alertdialog')
    await waitFor(() => expect(archive).toHaveTextContent('Archive Rice 5kg?'))
    expect(calls).toEqual([])
  })
})

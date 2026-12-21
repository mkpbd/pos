import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { Product } from '@/features/products/api'
import { catalogManager } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** Audit PC-08 (searchable category filter) and PC-09 (Restore waits per row) on the products list. */

const unit = { id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false }
const category = (id: string, name: string, parent_id: string | null = null) => ({ id, parent_id, name, description: null, sort_order: 0, is_active: true })
const product = (id: string, name: string, archived = false): Product => ({
  id, name, description: null, type: 'standard', category: null, brand: null, unit, tax_rate: null,
  track_stock: true, track_batches: false, track_serials: false, max_discount_percent: null, options: null, is_active: true,
  archived_at: archived ? '2026-12-01T10:00:00+06:00' : null,
  variants: [{ id: `v-${id}`, sku: `SKU-${id}`, name: null, option_values: {}, purchase_price: '18.50', selling_price: '25.00', wholesale_price: null, reorder_level: '0.000', barcodes: [], is_active: true }],
  images: [],
})
const page = { pagination: { current_page: 1, per_page: 25, total: 2, last_page: 1 } }

describe('products list (audit)', () => {
  it('filters by a category found by typing part of its path (PC-08)', async () => {
    const user = userEvent.setup()
    const asked: (string | null)[] = []
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      'GET /categories': ok([category('c-1', 'Food'), category('c-2', 'Snacks', 'c-1'), category('c-3', 'Apparel')]),
      'GET /brands': ok([]),
      'GET /products': (_init, url) => {
        asked.push(url.searchParams.get('category_id'))
        return ok([product('p-1', 'Chips')], page)
      },
    })
    renderRoutes(routes, '/products')

    await user.click(await screen.findByRole('combobox', { name: 'Filter by category' }))
    await user.type(await screen.findByPlaceholderText('Search categories…'), 'snac')
    expect(screen.queryByRole('option', { name: 'Apparel' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('option', { name: 'Food › Snacks' }))

    await waitFor(() => expect(asked.at(-1)).toBe('c-2'))
    expect(screen.getByRole('combobox', { name: 'Filter by category' })).toHaveTextContent('Food › Snacks')
  })

  it('keeps the other Restore buttons usable while one product is restored (PC-09)', async () => {
    const user = userEvent.setup()
    let restored: Product | null = null
    const fetchMock = mockApi({
      'GET /auth/me': ok(catalogManager()),
      'GET /categories': ok([]),
      'GET /brands': ok([]),
      'GET /products': ok([product('p-1', 'Old Chips', true), product('p-2', 'Old Juice', true)], page),
      'POST /products/p-1/restore': () => {
        restored = product('p-1', 'Old Chips')
        return ok(restored)
      },
    })
    // Hold the restore request open until released.
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const reply = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).includes('/restore')) await gate
      return reply(input, init)
    })
    renderRoutes(routes, '/products?status=archived')

    const [first, second] = await screen.findAllByRole('button', { name: 'Restore' })
    await user.click(first!)
    await waitFor(() => expect(first).toBeDisabled())
    expect(second).toBeEnabled()

    release()
    await waitFor(() => expect(restored).not.toBeNull())
  })
})

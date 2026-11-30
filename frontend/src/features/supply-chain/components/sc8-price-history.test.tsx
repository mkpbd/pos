import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { priceChange, supplierTrend, type PricePoint } from '@/features/supply-chain/price-history'
import { makeCurrentUser, stockManager } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** SC8 §3 / §5: supplier price history (chart, stats, cheapest supplier) and the catalog's 90-day change. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const supplier = {
  id: 'sup-2', code: 'SUP-000002', name: 'Fresh Drinks Ltd', contact_person: null, email: null, phone: null, address: null, tax_number: null,
  payment_terms_days: 15, opening_balance: '0.00', notes: null, is_active: true, archived_at: null,
}
const fresh = { id: 'sup-2', code: 'SUP-000002', name: 'Fresh Drinks Ltd' }
const mills = { id: 'sup-1', code: 'SUP-000001', name: 'Local Mills' }
const entry = (id: string, variant: { id: string; product_name: string }, change: string | null) => ({
  id, supplier: fresh, variant: { ...variant, sku: variant.id.toUpperCase(), variant_name: null, unit_code: 'pcs', allow_decimal: false }, supplier_sku: null, unit_cost: '20.0000', pack_size: '24.000',
  min_order_qty: null, lead_time_days: 3, is_preferred: false, last_purchase_cost: null, last_purchased_at: null, is_active: true, price_change_90d_percent: change,
})

const points: PricePoint[] = [
  { supplier_id: 'sup-2', unit_cost: '18.0000', source_type: 'goods_receipt', source_id: 'gr-1', recorded_on: '2026-08-01' },
  { supplier_id: 'sup-1', unit_cost: '19.5000', source_type: 'supplier_quote', source_id: 'q-1', recorded_on: '2026-09-10' },
  { supplier_id: 'sup-2', unit_cost: '20.2500', source_type: 'catalog', source_id: null, recorded_on: '2026-11-15' },
]
const history = {
  variant_id: 'v-1',
  points,
  suppliers: [
    { supplier: fresh, points: 2, last: '20.2500', last_recorded_on: '2026-11-15', min: '18.0000', max: '20.2500', average: '19.1250', change_90d_percent: '12.50' },
    { supplier: mills, points: 1, last: '19.5000', last_recorded_on: '2026-09-10', min: '19.5000', max: '19.5000', average: '19.5000', change_90d_percent: null },
  ],
  cheapest_supplier: { supplier: mills, unit_cost: '19.5000', recorded_on: '2026-09-10' },
}

describe('price history helpers', () => {
  it('formats the 90-day change with its direction', () => {
    expect(priceChange('12.50')).toEqual({ text: '+12.5 %', direction: 'up' })
    expect(priceChange('-4.00')).toEqual({ text: '−4 %', direction: 'down' })
    expect(priceChange('0.00')).toEqual({ text: '0 %', direction: 'flat' })
    expect(priceChange(null)).toBeNull()
  })

  it("charts one supplier's points in order", () => {
    expect(supplierTrend(points, 'sup-2').map((p) => [p.values.cost, p.longLabel])).toEqual([
      ['18.0000', '1 Aug 2026 · Receipt'],
      ['20.2500', '15 Nov 2026 · Catalog'],
    ])
  })
})

describe('Supplier catalog — price history', () => {
  it('shows the 90-day change and opens the price history with stats and the cheapest supplier', async () => {
    const user = userEvent.setup()
    const queries: URLSearchParams[] = []
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /suppliers/sup-2': ok(supplier),
      'GET /purchasing/supplier-products': paged([entry('sp-1', { id: 'v-1', product_name: 'Mango Juice 1L' }, '12.50'), entry('sp-2', { id: 'v-2', product_name: 'Lemon Soda' }, '-4.00')]),
      'GET /purchasing/price-history': (_init, url) => {
        queries.push(url.searchParams)
        return ok(history)
      },
    })
    renderRoutes(routes, '/suppliers/sup-2')

    const juiceRow = (await screen.findByText('Mango Juice 1L')).closest('tr') as HTMLElement
    const up = within(juiceRow).getByText('+12.5 %')
    expect(up.closest('span')).toHaveClass('text-destructive-soft-foreground')
    const down = within(screen.getByText('Lemon Soda').closest('tr') as HTMLElement).getByText('−4 %')
    expect(down.closest('span')).toHaveClass('text-success-soft-foreground')

    await user.click(within(juiceRow).getByRole('button', { name: 'Price history of Mango Juice 1L' }))
    const dialog = await screen.findByRole('dialog', { name: 'Price history · Mango Juice 1L' })
    expect(queries[0]?.get('variant_id')).toBe('v-1')
    expect(await within(dialog).findByRole('note')).toHaveTextContent('Cheapest now: Local Mills at BDT 19.5000 per unit (since 2026-09-10).')

    // The chart starts on this supplier; its hidden data table carries every point.
    expect(within(dialog).getByRole('group', { name: /Unit cost from Fresh Drinks Ltd/ })).toBeInTheDocument()
    expect(within(dialog).getByRole('img', { name: '15 Nov 2026 · Catalog: Unit cost BDT 20.2500' })).toBeInTheDocument()

    const freshStats = within(dialog).getByRole('row', { name: /Fresh Drinks Ltd 2 prices/ })
    expect(freshStats).toHaveTextContent('BDT 20.2500')
    expect(freshStats).toHaveTextContent('BDT 18.0000')
    expect(freshStats).toHaveTextContent('BDT 19.1250')
    expect(freshStats).toHaveTextContent('+12.5 %')
    expect(within(dialog).getByRole('row', { name: /Local Mills 1 price/ })).toHaveTextContent('—')

    await user.click(within(dialog).getByRole('combobox', { name: 'Supplier on the chart' }))
    await user.click(await screen.findByRole('option', { name: 'Local Mills' }))
    expect(within(dialog).getByRole('group', { name: /Unit cost from Local Mills/ })).toBeInTheDocument()
    expect(within(dialog).getByRole('img', { name: '10 Sept 2026 · Quote: Unit cost BDT 19.5000' })).toBeInTheDocument()
  })

  it('is hidden without products.view_cost', async () => {
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['branches.view', 'suppliers.view', 'purchases.view'] })),
      'GET /suppliers/sup-2': ok(supplier),
      'GET /purchasing/supplier-products': paged([entry('sp-1', { id: 'v-1', product_name: 'Mango Juice 1L' }, null)]),
    })
    renderRoutes(routes, '/suppliers/sup-2')

    const row = (await screen.findByText('Mango Juice 1L')).closest('tr') as HTMLElement
    expect(within(row).queryByRole('button', { name: /Price history/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: '90 days' })).not.toBeInTheDocument()
  })
})

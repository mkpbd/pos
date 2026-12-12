import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { toCartInput, useCartStore } from '@/features/pos/cart-store'
import { branchesWithStores, loyaltyOff, openSessionReport, posCashier } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 48, total: items.length, last_page: 1 } })

const juice = {
  key: 'k-1', variant_id: 'v-1', label: 'Mango Juice', sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false, track_serials: false, price: '25.00',
  quantity: '1', discount: null, serials: [], unit_price: null, price_approval_id: null, open_price: false,
}

/** HR3c: the till names the salesperson of a sale (sales commission). */
describe('Sold by at the till (HR3c)', () => {
  beforeEach(() => {
    localStorage.clear()
    document.cookie = 'XSRF-TOKEN=t'
    useCartStore.setState({ carts: {} })
  })

  it('picks a salesperson of the store branch, sends them with the cart, and clears back to the cashier', async () => {
    const user = userEvent.setup()
    const urls: string[] = []
    mockApi({
      'GET /auth/me': ok(posCashier()),
      'GET /branches': paged(branchesWithStores()),
      'GET /categories': ok([]),
      'GET /customers': paged([]),
      'GET /register-sessions/current': ok(openSessionReport()),
      'GET /loyalty/settings': ok(loyaltyOff()),
      'GET /pos/catalog': paged([]),
      'GET /pos/salespeople': (_init, url) => {
        urls.push(url.search)
        return ok([{ id: 'u-4', name: 'Pos Cashier' }, { id: 'u-7', name: 'Rina Akter' }])
      },
    })
    renderRoutes(routes, '/pos')

    const trigger = await screen.findByRole('button', { name: 'Sold by' })
    expect(urls).toHaveLength(0)
    await user.click(trigger)
    await user.click(await screen.findByRole('option', { name: 'Rina Akter' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sold by' })).toHaveTextContent('Rina Akter'))
    expect(urls[0]).toContain('store_id=s-1')
    const cart = useCartStore.getState().carts['b-1']!
    expect(cart.soldBy).toEqual({ id: 'u-7', name: 'Rina Akter' })
    expect(toCartInput({ ...cart, lines: [juice] })?.sold_by_user_id).toBe('u-7')

    await user.click(screen.getByRole('button', { name: 'Sold by' }))
    await user.click(await screen.findByRole('option', { name: 'Me (the cashier)' }))
    await waitFor(() => expect(useCartStore.getState().carts['b-1']?.soldBy).toBeNull())
    expect('sold_by_user_id' in (toCartInput({ ...useCartStore.getState().carts['b-1']!, lines: [juice] }) ?? {})).toBe(false)
  })
})

import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { useCartStore } from '@/features/pos/cart-store'
import { splitTimes, timesUnits, useTillViewStore } from '@/features/pos/till-view'
import { branchesWithStores, loyaltyOff, openSessionReport, posCashier } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

// PT1: "3*" before a scan, compact tiles, the full-screen till, the phone Pay bar, quick cash.

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 48, total: items.length, last_page: 1 } })

const juice = {
  variant_id: 'v-1', product_id: 'p-1', product_name: 'Mango Juice', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false,
  price: '25.00', tax_rate: '0.0000', max_discount_percent: null, track_stock: true, track_batches: false, track_serials: false,
  category_id: null, image_url: '/favicon.svg', on_hand: '12.000', sellable: true,
}
const phone = { ...juice, variant_id: 'v-2', product_id: 'p-2', product_name: 'Phone X', sku: 'PHONE-X', track_serials: true, image_url: null }

const priced = (quantity: string, total: string) => ({
  store: { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' },
  customer: null, currency: 'BDT', tax_mode: 'exclusive',
  lines: [{
    position: 0, variant_id: 'v-1', product_name: 'Mango Juice', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false,
    track_stock: true, track_serials: false, max_discount_percent: null, quantity, unit_price: '25.00', tax_rate: '0.0000', discount: null,
    available: '12.000', line_subtotal: total, discount_amount: '0.00', invoice_discount_share: '0.00', net_amount: total, tax_amount: '0.00', line_total: total,
  }],
  invoice_discount: null,
  subtotal: total, item_discount_total: '0.00', invoice_discount_total: '0.00', discount_total: '0.00', net_total: total, tax_total: '0.00', total,
})

/** Every priced quantity and every catalog search, in order. */
function till(total = '75.00') {
  const quantities: string[] = []
  const searches: string[] = []
  const lookups: string[] = []
  mockApi({
    'GET /auth/me': ok(posCashier()),
    'GET /branches': paged(branchesWithStores()),
    'GET /categories': ok([]),
    'GET /customers': paged([]),
    'GET /register-sessions/current': ok(openSessionReport()),
    'GET /loyalty/settings': ok(loyaltyOff()),
    'GET /pos/catalog': (_init, url) => {
      searches.push(url.searchParams.get('search') ?? '')
      return paged([juice, phone])
    },
    'GET /pos/lookup': (_init, url) => {
      const code = url.searchParams.get('code') ?? ''
      lookups.push(code)
      return code === '4006381333931' ? ok(juice) : code === 'PHONE-X' ? ok(phone) : fail(404, 'NOT_FOUND', 'Not found.')
    },
    'POST /pos/price': (init) => {
      const body = JSON.parse(String(init.body)) as { lines: { quantity: string }[] }
      const quantity = body.lines[0]?.quantity ?? '1'
      quantities.push(quantity)
      return ok(priced(quantity, total))
    },
  })
  return { quantities, searches, lookups }
}

beforeEach(() => {
  localStorage.clear()
  useCartStore.setState({ carts: {} })
  useTillViewStore.setState({ fullScreen: false, compact: false })
})

describe('splitTimes', () => {
  it('reads a whole quantity before * or ×, and nothing else', () => {
    expect(splitTimes('3*4006381333931')).toEqual({ times: 3, rest: '4006381333931', bad: false })
    expect(splitTimes(' 12 × mango ')).toEqual({ times: 12, rest: 'mango', bad: false })
    expect(splitTimes('3*')).toEqual({ times: 3, rest: '', bad: false })
    // A code with an X in it stays a code.
    expect(splitTimes('2X-100')).toEqual({ times: null, rest: '2X-100', bad: false })
    expect(splitTimes('0*abc')).toMatchObject({ times: null, bad: true })
    expect(splitTimes('10000*')).toMatchObject({ times: null, bad: true })
    expect(timesUnits('24', 3)).toBe('72')
  })
})

describe('PT1 till view', () => {
  it('adds a scanned product 3 times after "3*"', async () => {
    const user = userEvent.setup()
    const api = till()
    renderRoutes(routes, '/pos')

    const scanner = await screen.findByRole('textbox', { name: 'Scan barcode or search products' })
    await screen.findByRole('button', { name: /Mango Juice/ })
    await user.type(scanner, '3*')
    expect(screen.getByTestId('pos-times')).toHaveTextContent('× 3')
    // The grid is not searched for "3*".
    expect(api.searches.every((s) => s === '')).toBe(true)
    await user.type(scanner, '4006381333931{Enter}')

    await waitFor(() => expect(api.quantities.at(-1)).toBe('3'))
    expect(api.lookups).toEqual(['4006381333931'])
    expect(scanner).toHaveValue('')
    expect(screen.queryByTestId('pos-times')).not.toBeInTheDocument()
  })

  it('adds a picked tile 3 times and searches the words after "3*"', async () => {
    const user = userEvent.setup()
    const api = till()
    renderRoutes(routes, '/pos')

    const scanner = await screen.findByRole('textbox', { name: 'Scan barcode or search products' })
    await user.type(scanner, '3*mango')
    await waitFor(() => expect(api.searches).toContain('mango'))
    await user.click(await screen.findByRole('button', { name: /Mango Juice/ }))

    await waitFor(() => expect(api.quantities.at(-1)).toBe('3'))
    expect(scanner).toHaveValue('')
  })

  it('refuses a quantity out of range, and 2 serial-numbered units at once', async () => {
    const user = userEvent.setup()
    const api = till()
    renderRoutes(routes, '/pos')

    const scanner = await screen.findByRole('textbox', { name: 'Scan barcode or search products' })
    await screen.findByRole('button', { name: /Mango Juice/ })
    await user.type(scanner, '0*4006381333931')
    expect(screen.getByTestId('pos-times')).toHaveTextContent('1–9999 only')
    await user.keyboard('{Enter}')
    expect(api.lookups).toEqual([])

    await user.clear(scanner)
    await user.type(scanner, '2*')
    await user.click(screen.getByRole('button', { name: /Phone X/ }))
    expect(api.quantities).toEqual([])
    // The quantity stays for the next product.
    expect(scanner).toHaveValue('2*')
  })

  it('hides the pictures and remembers it', async () => {
    const user = userEvent.setup()
    till()
    renderRoutes(routes, '/pos')

    const tile = await screen.findByRole('button', { name: /Mango Juice/ })
    expect(tile.querySelector('img')).not.toBeNull()
    await user.click(screen.getByRole('button', { name: 'Hide pictures (more products on screen)' }))

    expect(screen.getByRole('button', { name: /Mango Juice/ }).querySelector('img')).toBeNull()
    expect(screen.getByRole('button', { name: 'Show pictures' })).toHaveAttribute('aria-pressed', 'true')
    expect(JSON.parse(localStorage.getItem('pos-till-view') ?? '{}')).toMatchObject({ state: { compact: true } })
  })

  it('hides the admin menu for a full-screen till, and shows it again', async () => {
    const user = userEvent.setup()
    till()
    renderRoutes(routes, '/pos')

    await screen.findByRole('button', { name: /Mango Juice/ })
    const links = () => screen.queryAllByRole('navigation', { name: 'Main' })
    expect(links().length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'Full-screen till (hide the menu)' }))

    expect(links()).toHaveLength(0)
    expect(useTillViewStore.getState().fullScreen).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Show the menu' }))
    expect(links().length).toBeGreaterThan(0)
  })

  it('keeps the size of the sale and Pay at hand at the bottom, and offers each quick cash amount once', async () => {
    const user = userEvent.setup()
    till('810.00')
    renderRoutes(routes, '/pos')

    await user.click(await screen.findByRole('button', { name: /Mango Juice/ }))
    const bar = await screen.findByTestId('pos-pay-bar')
    expect(bar).toHaveTextContent('1 item')
    await waitFor(() => expect(within(bar).getByRole('button', { name: /^Pay BDT 810\.00/ })).toBeInTheDocument())
    await user.click(within(bar).getByRole('button', { name: /^Pay/ }))

    const dialog = await screen.findByRole('dialog', { name: 'Payment' })
    // 810 rounds up to 900 and to 1,000 (twice, by 500 and by 1,000): 1,000 is offered once.
    expect(within(dialog).getByRole('button', { name: '900.00' })).toBeInTheDocument()
    expect(within(dialog).getAllByRole('button', { name: '1,000.00' })).toHaveLength(1)
  })
})

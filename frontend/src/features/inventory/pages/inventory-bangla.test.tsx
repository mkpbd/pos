import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { branchesWithStores, makeCurrentUser, STOCK_MANAGER_PERMISSIONS } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN2b: the stock list, transfers, a new adjustment and stocktakes in Bangla, with no English UI words left. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const manager = () => makeCurrentUser({ permissions: [...STOCK_MANAGER_PERMISSIONS, 'inventory.stocktake', 'inventory.manage'] })
const store = (id: string, name: string) => ({ id, code: id.toUpperCase(), name, branch_id: 'b-1', branch_name: 'Main Branch' })
const juice = { id: 'v-1', product_id: 'p-1', product_name: 'Mango Juice 1L', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', track_batches: false, allow_decimal: false }

afterEach(() => resetAdminLocale())

describe('Inventory in Bangla (BN2b)', () => {
  it('lists stock in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /branches': paged(branchesWithStores()),
      'GET /inventory/stock': paged([{ store: store('s-1', 'Shop floor'), variant: juice, location: null, quantity: '3.000', reorder_level: '10.000', is_low: true, value: '55.50', updated_at: null }]),
    })
    renderRoutes(routes, '/inventory')

    expect(await screen.findByText('Mango Juice 1L')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'স্টক' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'হাতে আছে' })).toBeInTheDocument()
    expect(screen.getByText('কম')).toBeInTheDocument()
    expect(screen.getByText('লোকেশন নেই')).toBeInTheDocument()
    expect(screen.getByText('৳55.50')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'নতুন সমন্বয়' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('lists transfers in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /inventory/transfers': paged([{
        id: 't-1', number: 'TRF-000001', status: 'in_transit', from_store: store('s-2', 'Warehouse'), to_store: store('s-1', 'Shop floor'),
        note: null, lines_count: 2, has_discrepancy: true, can_receive: true, can_cancel: true, dispatched_at: '2026-10-31T08:00:00Z', completed_at: null,
      }]),
    })
    renderRoutes(routes, '/inventory/transfers')

    expect(await screen.findByRole('link', { name: 'TRF-000001' })).toBeInTheDocument()
    expect(screen.getByText('পথে আছে')).toBeInTheDocument()
    expect(screen.getByText('গরমিল')).toBeInTheDocument()
    expect(screen.getByText('2টি লাইন')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'গ্রহণ করুন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('shows a new adjustment and its validation in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /branches': paged(branchesWithStores()),
    })
    renderRoutes(routes, '/inventory/adjustments/new')

    expect(await screen.findByRole('heading', { name: 'নতুন স্টক সমন্বয়' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'লাইন যোগ করুন' })).toBeInTheDocument()
    // UX-IN-01: no reason is preselected.
    expect(screen.getByText('কারণ বেছে নিন')).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'সমন্বয় পোস্ট করুন' }))
    expect(await screen.findByText('একটি স্টোর বেছে নিন।')).toBeInTheDocument()
    expect(screen.getByText('একটি কারণ বেছে নিন।')).toBeInTheDocument()
    expect(screen.getByText('একটি পণ্য বেছে নিন।')).toBeInTheDocument()
    expect(screen.getByText('5 বা -2 এর মতো পরিমাণ (সর্বোচ্চ 3 দশমিক ঘর)।')).toBeInTheDocument()
  })

  it.each([
    ['/inventory/batches', 'স্টকে কোনো ব্যাচ নেই'],
    ['/inventory/movements', 'এখনো কোনো স্টক চলাচল নেই'],
    ['/inventory/near-expiry', 'শিগগির কিছুর মেয়াদ শেষ হচ্ছে না'],
    ['/inventory/recalls', 'কোনো রিকল করা ব্যাচ নেই'],
    ['/inventory/serials', 'এখনো কোনো সিরিয়াল নম্বর নেই'],
    ['/inventory/adjustments', 'এখনো কোনো সমন্বয় নেই'],
    ['/inventory/assemblies', 'এখনো কোনো কিট তৈরি হয়নি'],
    ['/inventory/locations?store_id=s-1', 'এখনো কোনো লোকেশন নেই'],
  ])('shows the empty %s page in Bangla', async (path, empty) => {
    await setAdminLocale('bn')
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: [...STOCK_MANAGER_PERMISSIONS, 'inventory.manage', 'inventory.assemble'] })),
      'GET /branches': paged(branchesWithStores()),
      'GET /inventory/batches': ok([]),
      'GET /inventory/movements': paged([]),
      'GET /inventory/near-expiry': ok([], { count: 0, total_value: null }),
      'GET /inventory/recalls': ok([]),
      'GET /inventory/serials': paged([]),
      'GET /inventory/adjustments': paged([]),
      'GET /inventory/assemblies': paged([]),
      'GET /inventory/stores/s-1/locations': ok([]),
      'GET /suppliers': paged([]),
    })
    renderRoutes(routes, path)

    expect(await screen.findByText(empty)).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('lists stocktakes and shows a refused start in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /branches': paged(branchesWithStores()),
      'GET /inventory/stocktakes': paged([{
        id: 'st-1', number: 'ST-000001', status: 'counting', scope: 'all', scope_ids: null, blind: true, notes: null, store_id: 's-1', store: store('s-1', 'Shop floor'),
        started_at: '2026-11-24T03:00:00Z', posted_at: null, posted_by: null, adjustment: null, uncounted_policy: null, lines_count: 3, counted_count: 1, created_at: '2026-11-24T02:59:00Z',
      }]),
      'POST /inventory/stocktakes': fail(409, 'STOCKTAKE_OPEN', 'This store already has an open stocktake (ST-000001): finish or cancel it first.', { stocktake_id: 'st-1', number: 'ST-000001' }),
    })
    renderRoutes(routes, '/inventory/stocktakes')

    expect(await screen.findByRole('link', { name: 'ST-000001' })).toBeInTheDocument()
    expect(screen.getByText('গণনা চলছে')).toBeInTheDocument()
    expect(screen.getByText(/সব পণ্য/)).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'নতুন স্টক গণনা' }))
    const dialog = await screen.findByRole('dialog', { name: 'নতুন স্টক গণনা' })
    await user.click(within(dialog).getByRole('combobox', { name: 'স্টোর' }))
    await user.click(await screen.findByRole('option', { name: 'Shop floor (FLOOR)' }))
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'গণনা শুরু করুন' }))

    expect(await within(dialog).findByText(bn['errors.STOCKTAKE_OPEN'])).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'খুলুন' })).toHaveAttribute('href', '/inventory/stocktakes/st-1')
  })
})

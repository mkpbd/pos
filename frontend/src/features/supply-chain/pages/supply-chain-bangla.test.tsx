import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { useSessionStore } from '@/stores/session-store'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { branchesWithStores, makeCurrentUser, STOCK_MANAGER_PERMISSIONS } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN2b: reorder suggestions, demand events and a supplier's catalog in Bangla, with no English UI words left. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const manager = () => makeCurrentUser({ permissions: [...STOCK_MANAGER_PERMISSIONS, 'inventory.manage', 'purchases.settings'] })
const fresh = { id: 'sup-2', name: 'Fresh Drinks Ltd' }

const suggestion = (overrides: Record<string, unknown>) => ({
  on_hand: '4.000', on_order: '0.000', in_transit: '0.000', avg_daily: '2.500', reorder_point: '10.000', target: '45.000',
  suggested_purchase: '0.000', suggested_transfer: '0.000', supplier: null, unit_cost: null, lead_time_days: 7, reason: 'velocity', days_of_cover: '1.6',
  ...overrides,
})
const juice = suggestion({
  variant: { id: 'v-1', sku: 'JUICE-1L', product_name: 'Mango Juice 1L', variant_name: null, unit: 'pcs', allow_decimal: false },
  suggested_purchase: '48.000', supplier: fresh, unit_cost: '18.5000', lead_time_days: 3, pack_size: '24.000', min_order_qty: null, draft_on_order: '24.000',
})
const rice = suggestion({
  variant: { id: 'v-2', sku: 'RICE-KG', product_name: 'Miniket Rice', variant_name: '5 kg', unit: 'kg', allow_decimal: true },
  suggested_purchase: '20.500', supplier: { id: 'sup-1', name: 'Local Mills' }, unit_cost: '61.0000', reason: 'below_min', days_of_cover: null,
})
const soap = suggestion({
  variant: { id: 'v-3', sku: 'SOAP', product_name: 'Bath Soap', variant_name: null, unit: 'pcs', allow_decimal: false },
  suggested_purchase: '12.000', suggested_transfer: '6.000',
})

beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))
afterEach(() => resetAdminLocale())

describe('Supply chain in Bangla (BN2b)', () => {
  it('shows reorder suggestions in Bangla and a refused transfer in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /branches': paged(branchesWithStores()),
      'GET /suppliers': paged([{ ...fresh, code: 'SUP-2', is_active: true }]),
      'GET /purchasing/supplier-products/lookup': ok([]),
      'GET /inventory/replenishment-settings': ok({ source_store_id: 's-2', source_store: { id: 's-2', name: 'Warehouse' }, coverage_days: 14, velocity_days: 30, safety_days: 3 }),
      'GET /purchasing/reorder-suggestions': (_init, url) => paged(url.searchParams.get('only') === 'transfer' ? [soap] : [juice, rice, soap]),
      'POST /purchasing/reorder-suggestions/transfers': fail(422, 'NO_SOURCE_STORE', 'Choose a source store in the replenishment settings first.'),
    })
    renderRoutes(routes, '/purchasing/reorder')

    const row = (await screen.findByText('Mango Juice 1L')).closest('tr') as HTMLElement
    expect(within(row).getByLabelText('Mango Juice 1L-এর কেনার পরিমাণ')).toHaveValue('48')
    expect(within(row).getByText('2 × 24')).toBeInTheDocument()
    expect(within(row).getByText('1.6 দিন')).toBeInTheDocument()
    expect(within(row).getByText('24 pcs আগেই খসড়া অর্ডারে আছে')).toBeInTheDocument()
    const riceRow = screen.getByText('Miniket Rice — 5 kg').closest('tr') as HTMLElement
    expect(within(riceRow).getByText('ন্যূনতমের নিচে')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'হাতে আছে' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'কেনা' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('tab', { name: 'ট্রান্সফার' }))
    expect(await screen.findByText('Bath Soap')).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Bath Soap বাছুন' }))
    await user.click(screen.getByRole('button', { name: 'ট্রান্সফার তৈরি করুন' }))
    const dialog = await screen.findByRole('dialog', { name: 'স্টক পূরণের ট্রান্সফার তৈরি করুন' })
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'ট্রান্সফার তৈরি করুন' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(bn['errors.NO_SOURCE_STORE'])
  })

  it('lists demand events in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /purchasing/demand-events': paged([
        { id: 'de-1', name: 'Eid shopping', starts_on: '2027-03-01', ends_on: '2027-03-10', uplift_percent: '40.00', category_ids: null, categories: null, notes: null },
      ]),
    })
    renderRoutes(routes, '/purchasing/demand-events')

    const row = (await screen.findByText('Eid shopping')).closest('tr') as HTMLElement
    expect(within(row).getByText('+40 %')).toBeInTheDocument()
    expect(within(row).getByText('সব')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'চাহিদা বৃদ্ধি' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })
})

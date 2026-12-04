import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { ShippingZone } from '@/features/shipping/api'
import { couriers, orderManager } from '@/features/web-orders/test-data'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3b: Online store → Shipping (zones, methods, couriers) in Bangla; zone, method and courier names are data. */

const divisions = [{ id: 3, name: 'Dhaka', name_bn: 'ঢাকা' }]
const districts = [{ id: 26, division_id: 3, name: 'Dhaka', name_bn: 'ঢাকা' }, { id: 47, division_id: 3, name: 'Gazipur', name_bn: 'গাজীপুর' }]
const zone = (): ShippingZone => ({
  id: 'z-1', name: 'Dhaka city', is_active: true, sort_order: 0, districts: [{ id: 26, name: 'Dhaka' }],
  methods: [{ id: 'sm-1', zone_id: 'z-1', name: 'Home delivery', description: null, fee: '60.00', free_over: '2000.00', cod_allowed: true, cod_fee: '0.00', eta_min_days: 1, eta_max_days: 2, is_active: true, sort_order: 0, weight_included_kg: '1.000', fee_per_extra_kg: '20.00' }],
})

afterEach(() => resetAdminLocale())

describe('Shipping in Bangla (BN3b)', () => {
  it('lists zones and methods in Bangla and explains a district taken by another zone', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /shipping/zones': ok([zone()]),
      'GET /geography/divisions': ok(divisions),
      'GET /geography/districts': ok(districts),
      'POST /shipping/zones': fail(422, 'DISTRICT_IN_OTHER_ZONE', 'A district can be in one delivery zone only: Gazipur (Outside).', { district_ids: [47] }),
    })
    renderRoutes(routes, '/storefront/shipping')

    const table = await screen.findByRole('table', { name: 'Dhaka city-এ ডেলিভারির পদ্ধতি' })
    expect(within(table).getByRole('columnheader', { name: 'চার্জ' })).toBeInTheDocument()
    const row = within(table).getByText('Home delivery').closest('tr') as HTMLElement
    expect(row).toHaveTextContent('৳60.00 · ৳2,000.00-এর বেশি হলে ফ্রি')
    expect(row).toHaveTextContent('+ 1 কেজির বেশি হলে প্রতি কেজি ৳20.00')
    expect(row).toHaveTextContent('হ্যাঁ')
    expect(screen.getByText('1টি জেলা')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'পদ্ধতি যোগ করুন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'নতুন জোন' }))
    const dialog = await screen.findByRole('dialog', { name: 'নতুন ডেলিভারি জোন' })
    await user.type(within(dialog).getByLabelText('জোনের নাম'), 'Outer ring')
    await user.click(await within(dialog).findByRole('checkbox', { name: 'Gazipur' }))
    expect(within(dialog).getByText('(1টি বাছাই করা)')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'জোন তৈরি করুন' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('কিছু জেলা আগে থেকেই অন্য জোনে আছে; তালিকা নতুন করে আনা হয়েছে। Gazipur সরান, অথবা আগে অন্য জোন থেকে সেগুলো বাদ দিন।')
    expect(englishLeftovers(screenText(dialog))).toEqual([])
  })

  it('lists couriers in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(orderManager()), 'GET /shipping/couriers': ok(couriers()) })
    renderRoutes(routes, '/storefront/shipping/couriers')

    const table = await screen.findByRole('table', { name: 'কুরিয়ার' })
    expect(within(table).getByRole('switch', { name: 'RedX চালু' })).not.toBeChecked()
    expect(within(table).getAllByText('নেই')).toHaveLength(2)
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'নতুন কুরিয়ার' }))
    const dialog = await screen.findByRole('dialog', { name: 'নতুন কুরিয়ার' })
    await user.click(within(dialog).getByRole('button', { name: 'কুরিয়ার যোগ করুন' }))
    expect(await within(dialog).findByText('আবশ্যক।')).toBeInTheDocument()
    expect(englishLeftovers(screenText(dialog))).toEqual([])
  })
})

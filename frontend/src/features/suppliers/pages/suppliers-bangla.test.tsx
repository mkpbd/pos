import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: vi.fn(), error: toastError, message: vi.fn() }) }
})

/** BN2b: the suppliers list, the supplier dialog and archiving in Bangla. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const manager = () => makeCurrentUser({ permissions: ['branches.view', 'suppliers.view', 'suppliers.manage', 'purchases.view', 'purchases.pay'] })
const mills = {
  id: 'sup-1', code: 'SUP-000001', name: 'Local Mills', contact_person: 'Karim', phone: '01711000000', email: null, address: null, tax_number: null,
  payment_terms_days: 30, opening_balance: '0.00', notes: null, is_active: true, archived_at: null,
}

beforeEach(() => toastError.mockReset())
afterEach(() => resetAdminLocale())

describe('Suppliers in Bangla (BN2b)', () => {
  it('lists suppliers, validates the dialog and shows a refused archive in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /suppliers': paged([mills, { ...mills, id: 'sup-2', code: 'SUP-000002', name: 'Fresh Foods', payment_terms_days: 0, is_active: false }]),
      'GET /purchasing/supplier-balances': ok({ 'sup-1': '1500.00', 'sup-2': '0.00' }),
      'DELETE /suppliers/sup-1': fail(409, 'IN_USE', 'The supplier has open purchase orders.'),
    })
    renderRoutes(routes, '/suppliers')

    expect(await screen.findByRole('heading', { name: 'সাপ্লায়ার' })).toBeInTheDocument()
    expect(await screen.findByText('Local Mills')).toBeInTheDocument()
    expect(screen.getByText('30 দিন')).toBeInTheDocument()
    expect(screen.getByText('নগদে')).toBeInTheDocument()
    expect(screen.getByText('বন্ধ')).toBeInTheDocument()
    expect(await screen.findByText('৳1,500.00')).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'নতুন সাপ্লায়ার' }))
    const dialog = await screen.findByRole('dialog', { name: 'নতুন সাপ্লায়ার' })
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'সাপ্লায়ার তৈরি করুন' }))
    expect(await within(dialog).findByText(bn['suppliers.validation.required'])).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'বাতিল' }))

    await user.click(screen.getByRole('button', { name: 'Local Mills আর্কাইভ করুন' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Local Mills আর্কাইভ করবেন?' })
    await user.click(within(confirm).getByRole('button', { name: 'আর্কাইভ করুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.IN_USE']))
  })
})

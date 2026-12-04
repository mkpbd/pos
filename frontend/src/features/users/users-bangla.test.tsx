import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { ManagedUser } from '@/features/users/api'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3a: users, their actions and the user form in Bangla; built-in role names translated by system key. */

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: vi.fn(), error: toastError, message: vi.fn() }) }
})

const roles = [
  { id: 'r-1', name: 'Organization Admin', description: 'Full access to every module and branch of the organization.', system_key: 'organization_admin', is_system: true, users_count: 1, permissions: [] },
  { id: 'r-3', name: 'Cashier', description: 'Operates the POS terminal and serves customers.', system_key: 'cashier', is_system: true, users_count: 1, permissions: [] },
  { id: 'r-9', name: 'Night shift', description: null, system_key: null, is_system: false, users_count: 0, permissions: [] },
]
const self: ManagedUser = {
  id: 'u-1', name: 'Rahim Uddin', email: 'rahim@corner.test', phone: null, status: 'active', is_platform_admin: false,
  last_login_at: null, roles: [{ id: 'r-1', name: 'Organization Admin', system_key: 'organization_admin' }], branch_ids: ['b-1'], created_at: '',
}
const karim: ManagedUser = {
  ...self, id: 'u-2', name: 'Karim Mia', email: 'karim@corner.test', status: 'inactive', roles: [{ id: 'r-3', name: 'Cashier', system_key: 'cashier' }],
  two_factor_enabled: true, pin_set: true, is_locked: true, locked_until: null,
}

beforeEach(() => {
  toastError.mockReset()
  document.cookie = 'XSRF-TOKEN=t'
})
afterEach(() => resetAdminLocale())

describe('Users in Bangla (BN3a)', () => {
  it('lists users with translated built-in roles, opens the form, and shows a refused reset in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser()),
      'GET /users': ok([self, karim], { pagination: { current_page: 1, per_page: 25, total: 2, last_page: 1 } }),
      'GET /roles': ok(roles),
      'POST /users/u-2/two-factor/reset': fail(422, 'PRIVILEGE_ESCALATION', 'Platform administrators can only be managed by platform administrators.'),
    })
    renderRoutes(routes, '/users')

    expect(await screen.findByRole('heading', { name: 'ইউজার' })).toBeInTheDocument()
    const row = (await screen.findByText('Karim Mia')).closest('tr') as HTMLElement
    expect(within(row).getByText('ক্যাশিয়ার')).toBeInTheDocument()
    expect(within(row).getByText('বন্ধ')).toBeInTheDocument()
    expect(within(row).getByText('PIN আছে')).toBeInTheDocument()
    expect(within(row).getByText('লক করা')).toBeInTheDocument()
    expect(within(row).getByText('কখনো না')).toBeInTheDocument()
    expect(screen.getByText('(আপনি)')).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'নতুন ইউজার' }))
    const dialog = await screen.findByRole('dialog', { name: 'নতুন ইউজার' })
    expect(within(dialog).getByRole('checkbox', { name: /প্রতিষ্ঠানের অ্যাডমিন/ })).toBeInTheDocument()
    expect(within(dialog).getByRole('checkbox', { name: /Night shift/ })).toBeInTheDocument()
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'ইউজার তৈরি করুন' }))
    expect(await within(dialog).findByText('অন্তত একটি রোল দিন।')).toBeInTheDocument()
    expect(within(dialog).getByText(bn['auth.validation.minLength'])).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'বাতিল' }))

    await user.click(screen.getByRole('button', { name: 'Karim Mia-এর আরও কাজ' }))
    await user.click(await screen.findByRole('menuitem', { name: 'টু-ফ্যাক্টর রিসেট করুন' }))
    const confirm = await screen.findByRole('alertdialog')
    expect(englishLeftovers(screenText(confirm))).toEqual([])
    await user.click(within(confirm).getByRole('button', { name: 'টু-ফ্যাক্টর রিসেট করুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.PRIVILEGE_ESCALATION']))
  })
})

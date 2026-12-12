import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3a: roles and the permission catalog in Bangla, translated by system key / permission key / module. */

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: vi.fn(), error: toastError, message: vi.fn() }) }
})

// Permission keys are shown as codes next to each description; these contain no English UI words.
const catalog = [
  { module: 'Inventory', permissions: [{ name: 'inventory.assemble', description: 'Assemble and break down kits' }, { name: 'inventory.recall', description: 'Recall batches and lift recalls' }] },
  { module: 'Users', permissions: [{ name: 'users.manage', description: 'Create users, edit them, assign roles and branches, deactivate' }, { name: 'roles.manage', description: 'Create, edit and delete custom roles' }] },
]
const roles = [
  { id: 'r-3', name: 'Cashier', description: 'Operates the POS terminal and serves customers.', system_key: 'cashier', is_system: true, users_count: 2, permissions: ['inventory.recall'] },
  { id: 'r-9', name: 'Night shift', description: null, system_key: null, is_system: false, users_count: 0, permissions: ['users.manage'] },
]

beforeEach(() => {
  toastError.mockReset()
  document.cookie = 'XSRF-TOKEN=t'
})
afterEach(() => resetAdminLocale())

describe('Roles & permissions in Bangla (BN3a)', () => {
  it('shows roles and the permission catalog in Bangla, and a refused delete in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser()),
      'GET /roles': ok(roles),
      'GET /permissions': ok(catalog),
      'DELETE /roles/r-9': fail(422, 'ROLE_IN_USE', 'Remove this role from all users before deleting it.'),
    })
    renderRoutes(routes, '/roles')

    expect(await screen.findByRole('heading', { name: 'রোল ও অনুমতি' })).toBeInTheDocument()
    expect(await screen.findByText('ক্যাশিয়ার')).toBeInTheDocument()
    expect(screen.getByText('POS টার্মিনাল চালান ও কাস্টমারকে সেবা দেন।')).toBeInTheDocument()
    expect(screen.getByText('Night shift')).toBeInTheDocument()
    expect(screen.getByText('কোনো বিবরণ নেই।')).toBeInTheDocument()
    expect(screen.getByText('2 জন ইউজার')).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'ক্যাশিয়ার দেখুন' }))
    const dialog = await screen.findByRole('dialog', { name: 'ক্যাশিয়ার' })
    expect(within(dialog).getByText('স্টক')).toBeInTheDocument()
    expect(within(dialog).getByRole('checkbox', { name: 'ইউজার-এর সব অনুমতি' })).toBeInTheDocument()
    expect(within(dialog).getByText('কিট তৈরি ও কিট ভাঙা')).toBeInTheDocument()
    expect(within(dialog).getByText('নিজের বানানো রোল তৈরি, সম্পাদনা ও মুছে ফেলা')).toBeInTheDocument()
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    await user.click(within(dialog).getAllByRole('button', { name: 'বন্ধ করুন' })[0] as HTMLElement)

    await user.click(screen.getByRole('button', { name: 'Night shift মুছে ফেলুন' }))
    const confirm = await screen.findByRole('alertdialog')
    expect(englishLeftovers(screenText(confirm))).toEqual([])
    await user.click(within(confirm).getByRole('button', { name: 'মুছে ফেলুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.ROLE_IN_USE']))
  })

  it('shows the permission matrix in Bangla (AC2)', async () => {
    await setAdminLocale('bn')
    mockApi({ 'GET /auth/me': ok(makeCurrentUser()), 'GET /roles': ok(roles), 'GET /permissions': ok(catalog) })
    renderRoutes(routes, '/roles?view=matrix')

    const table = await screen.findByRole('table', { name: 'রোল অনুযায়ী অনুমতি' })
    expect(within(table).getByRole('checkbox', { name: 'ক্যাশিয়ার – কিট তৈরি ও কিট ভাঙা' })).toBeDisabled()
    expect(within(table).getByRole('button', { name: 'স্টক' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })
})

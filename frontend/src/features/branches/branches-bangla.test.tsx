import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3a: branches, the branch dialog and the stores sheet in Bangla (with the shared X button's "Close"). */

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: vi.fn(), error: toastError, message: vi.fn() }) }
})

const branch = {
  id: 'b-1', code: 'MAIN', name: 'Main Branch', email: null, phone: '01711000000', address: null, timezone: null, is_active: true, allow_negative_stock: true, created_at: '2026-01-01T00:00:00Z',
  stores: [
    { id: 's-1', branch_id: 'b-1', code: 'FLOOR', name: 'Shop floor', type: 'store', is_active: true },
    { id: 's-2', branch_id: 'b-1', code: 'WH', name: 'Godown 2', type: 'warehouse', is_active: false },
  ],
}

beforeEach(() => {
  toastError.mockReset()
  document.cookie = 'XSRF-TOKEN=t'
})
afterEach(() => resetAdminLocale())

describe('Branches in Bangla (BN3a)', () => {
  it('lists branches, edits one and shows its stores in Bangla, and a refused change in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['branches.view', 'branches.manage'] })),
      'GET /branches': ok([branch], { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 } }),
      'PATCH /branches/b-1': fail(422, 'LAST_ACTIVE_BRANCH', 'An organization must keep at least one active branch.'),
    })
    renderRoutes(routes, '/branches')

    expect(await screen.findByRole('heading', { name: 'ব্রাঞ্চ' })).toBeInTheDocument()
    expect(await screen.findByRole('columnheader', { name: 'স্টোর' })).toBeInTheDocument()
    expect(screen.getByText('মাইনাস স্টক')).toBeInTheDocument()
    expect(screen.getByText('চালু')).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'Main Branch সম্পাদনা' }))
    const dialog = await screen.findByRole('dialog', { name: 'Main Branch সম্পাদনা' })
    expect(within(dialog).getByRole('button', { name: 'বন্ধ করুন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    await user.click(within(dialog).getByRole('switch', { name: 'চালু' }))
    await user.click(within(dialog).getByRole('button', { name: 'পরিবর্তন সেভ করুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.LAST_ACTIVE_BRANCH']))
    await user.click(within(dialog).getByRole('button', { name: 'বাতিল' }))

    await user.click(screen.getByRole('button', { name: 'Main Branch-এর স্টোর' }))
    const sheet = await screen.findByRole('dialog', { name: 'Main Branch-এর স্টোর' })
    expect(within(sheet).getByText('গুদাম')).toBeInTheDocument()
    expect(within(sheet).getByText('বন্ধ')).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'বন্ধ করুন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(sheet))).toEqual([])
  })
})

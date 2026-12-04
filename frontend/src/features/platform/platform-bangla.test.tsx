import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { Organization } from '@/features/organization/api'
import { platformAdmin } from '@/features/system/testing'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3a: All organizations (platform administration) in Bangla. */

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: vi.fn(), error: toastError, message: vi.fn() }) }
})

const org = (overrides: Partial<Organization> = {}): Organization => ({
  id: 'o-1', name: 'Corner Shop', slug: 'corner-shop', legal_name: null, tax_number: null, email: null, phone: null, address: null,
  base_currency: 'BDT', timezone: 'Asia/Dhaka', tax_mode: 'exclusive', status: 'active', settings: {}, ...overrides,
})

beforeEach(() => {
  toastError.mockReset()
  document.cookie = 'XSRF-TOKEN=t'
})
afterEach(() => resetAdminLocale())

describe('All organizations in Bangla (BN3a)', () => {
  it('lists tenants and the provision form in Bangla, and a refused suspension in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(platformAdmin()),
      'GET /platform/organizations': ok([org(), org({ id: 'o-2', name: 'Dhaka Mart', slug: 'dhaka-mart', status: 'suspended' })], { pagination: { current_page: 1, per_page: 25, total: 2, last_page: 1 } }),
      'PATCH /platform/organizations/o-1/status': fail(403, 'FORBIDDEN', 'This action is unauthorized.'),
    })
    renderRoutes(routes, '/platform/organizations')

    expect(await screen.findByRole('heading', { name: 'সব প্রতিষ্ঠান' })).toBeInTheDocument()
    expect(await screen.findByText('স্থগিত')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'আবার চালু করুন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'নতুন প্রতিষ্ঠান' }))
    const dialog = await screen.findByRole('dialog', { name: 'নতুন প্রতিষ্ঠান' })
    await user.click(within(dialog).getByRole('button', { name: 'তৈরি করুন' }))
    expect(await within(dialog).findByText('সঠিক ই-মেইল ঠিকানা দিন।')).toBeInTheDocument()
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'বাতিল' }))

    await user.click(screen.getByRole('button', { name: 'স্থগিত করুন' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Corner Shop স্থগিত করবেন?' })
    expect(englishLeftovers(screenText(confirm))).toEqual([])
    await user.click(within(confirm).getByRole('button', { name: 'স্থগিত করুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.FORBIDDEN']))
  })
})

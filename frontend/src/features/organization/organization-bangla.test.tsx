import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { AlertSettings, Organization } from '@/features/organization/api'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3a: Organization settings (profile, security, alerts) in Bangla. */

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: vi.fn(), error: toastError, message: vi.fn() }) }
})

const organization: Organization = {
  id: 'o-1', name: 'Corner Shop', slug: 'corner-shop', legal_name: null, tax_number: null, email: null, phone: null, address: null,
  base_currency: 'BDT', timezone: 'Asia/Dhaka', tax_mode: 'exclusive', status: 'active', settings: { two_factor_policy: 'admins' },
  two_factor_summary: { users: 12, enabled: 5, required_missing: 2 },
}
const alerts: AlertSettings = {
  daily_summary: true, daily_summary_hour: 21, expiry_alert_days: 30, register_open_hours: 14, due_reminders: 'weekly', due_reminder_min: '100.00', due_reminder_weekday: 6,
}

beforeEach(() => {
  toastError.mockReset()
  document.cookie = 'XSRF-TOKEN=t'
})
afterEach(() => resetAdminLocale())

describe('Organization in Bangla (BN3a)', () => {
  it('shows the profile, security and alert cards in Bangla, and a refused save in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['organization.view', 'organization.update'] })),
      'GET /organization': ok(organization),
      'GET /settings/alerts': ok(alerts),
      'PATCH /organization': fail(403, 'FORBIDDEN', 'This action is unauthorized.'),
    })
    renderRoutes(routes, '/organization')

    expect(await screen.findByRole('heading', { name: 'প্রতিষ্ঠান' })).toBeInTheDocument()
    expect(await screen.findByText('ব্যবসার প্রোফাইল')).toBeInTheDocument()
    expect(screen.getByLabelText('ব্যবসার নাম')).toHaveValue('Corner Shop')
    expect(screen.getByRole('combobox', { name: 'টু-ফ্যাক্টর সাইন ইন' })).toHaveTextContent('অ্যাডমিনদের জন্য বাধ্যতামূলক')
    expect(screen.getByText('কর্মীর অ্যাকাউন্ট')).toBeInTheDocument()
    const alertsForm = await screen.findByRole('form', { name: 'অ্যালার্ট ও রিমাইন্ডার' })
    expect(within(alertsForm).getByRole('combobox', { name: 'সপ্তাহের দিন' })).toHaveTextContent('শনিবার')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.type(screen.getByLabelText('আইনগত নাম'), 'Corner Shop Ltd')
    await user.click(screen.getByRole('button', { name: 'সেটিংস সেভ করুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.FORBIDDEN']))
  })
})

import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { AlertSettings, Organization } from '@/features/organization/api'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** BN4: the receipt language is a store setting on the Organization page (Receipts card). */

const organization: Organization = {
  id: 'o-1', name: 'Corner Shop', slug: 'corner-shop', legal_name: null, tax_number: null, email: null, phone: null, address: null,
  base_currency: 'BDT', timezone: 'Asia/Dhaka', tax_mode: 'exclusive', status: 'active', settings: { receipt_footer: 'Thanks!' },
}
const alerts: AlertSettings = {
  daily_summary: true, daily_summary_hour: 21, expiry_alert_days: 30, register_open_hours: 14, due_reminders: 'off', due_reminder_min: '100.00', due_reminder_weekday: 6,
}

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=t'
})
afterEach(() => resetAdminLocale())

function mock(patches: unknown[]) {
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['organization.view', 'organization.update'] })),
    'GET /organization': ok(organization),
    'GET /settings/alerts': ok(alerts),
    'PATCH /organization': (init) => {
      const body = JSON.parse(String(init.body)) as { settings: Organization['settings'] }
      patches.push(body)
      return ok({ ...organization, settings: { ...organization.settings, ...body.settings } })
    },
  })
}

describe('Receipt language setting (BN4)', () => {
  it('defaults to English, explains thermal printing and saves Bangla', async () => {
    const user = userEvent.setup()
    const patches: unknown[] = []
    mock(patches)
    renderRoutes(routes, '/organization')

    const select = await screen.findByRole('combobox', { name: 'Receipt language' })
    expect(select).toHaveTextContent('English')
    expect(screen.getByText(/Thermal printers print a Bangla receipt as a picture/)).toBeInTheDocument()
    await user.click(select)
    await user.click(await screen.findByRole('option', { name: 'Bangla' }))
    await user.click(screen.getByRole('button', { name: 'Save settings' }))

    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]).toMatchObject({ settings: { receipt_language: 'bn', receipt_footer: 'Thanks!' } })
  })

  it('is labelled in Bangla on a Bangla screen', async () => {
    await setAdminLocale('bn')
    mock([])
    renderRoutes(routes, '/organization')

    expect(await screen.findByRole('combobox', { name: 'রসিদের ভাষা' })).toHaveTextContent('ইংরেজি')
    expect(screen.getByText(/থার্মাল প্রিন্টারে বাংলা রসিদ ছবি হিসেবে প্রিন্ট হয়/)).toBeInTheDocument()
  })
})

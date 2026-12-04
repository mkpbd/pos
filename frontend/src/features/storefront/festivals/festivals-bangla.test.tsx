import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { Festival } from '@/features/storefront/festivals/api'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/**
 * BN3b: Online store → Festivals follows the admin's language (it had its own English / বাংলা
 * switch before): the calendar with the Bangla festival names first, Latin digits, the setup
 * dialog, and a refused setup (HOME_FULL) in Bangla. Festival names and notes come from the server
 * in both languages.
 */

afterEach(() => resetAdminLocale())

const publisher = () => makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish', 'promotions.view'] })

const eid: Festival = {
  key: 'eid-ul-fitr',
  name: 'Eid-ul-Fitr',
  name_bn: 'ঈদুল ফিতর',
  kind: 'lunar',
  sale_wording: true,
  next: { year: 2028, starts_on: '2028-02-27', ends_on: '2028-02-29', expected: true, note: 'Depends on the moon sighting.', note_bn: 'চাঁদ দেখার ওপর নির্ভর করে।' },
  suggested: { starts_at: '2028-02-16T18:00:00+00:00', ends_at: '2028-02-29T17:59:00+00:00' },
  setup: null,
}
const ekushey: Festival = {
  key: 'ekushey',
  name: 'Ekushey February',
  name_bn: 'একুশে ফেব্রুয়ারি',
  kind: 'fixed',
  sale_wording: false,
  next: { year: 2028, starts_on: '2028-02-21', ends_on: '2028-02-21', expected: false, note: null, note_bn: null },
  suggested: { starts_at: '2028-02-19T18:00:00+00:00', ends_at: '2028-02-21T17:59:00+00:00' },
  setup: null,
}

const noPromotions = ok([], { pagination: { current_page: 1, per_page: 100, total: 0, last_page: 1 } })

describe('Festivals in Bangla (BN3b)', () => {
  it('shows the festival calendar in Bangla with Latin digits', async () => {
    await setAdminLocale('bn')
    mockApi({ 'GET /auth/me': ok(publisher()), 'GET /storefront/festivals': ok([eid, ekushey]) })
    renderRoutes(routes, '/storefront/festivals')

    const list = await screen.findByRole('list', { name: 'আগামী 12 মাসের উৎসব ও বিশেষ দিন' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(screen.getByRole('heading', { name: 'উৎসব' })).toBeInTheDocument()
    const eidRow = within(screen.getByTestId('festival-eid-ul-fitr'))
    expect(eidRow.getByRole('heading', { name: /^ঈদুল ফিতর/ })).toBeInTheDocument()
    expect(eidRow.getByText('Eid-ul-Fitr')).toHaveAttribute('lang', 'en')
    expect(eidRow.getByTestId('festival-status')).toHaveTextContent('সেট আপ করা হয়নি')
    expect(eidRow.getByTestId('festival-expected')).toHaveTextContent('সম্ভাব্য তারিখ')
    expect(eidRow.getByText(/চাঁদ দেখার ওপর নির্ভর করে/)).toBeInTheDocument()
    expect(eidRow.getByText(/27 ফেব্রুয়ারি,? 2028/)).toBeInTheDocument()
    expect(within(screen.getByTestId('festival-ekushey')).getByText(bn['festivals.tribute'])).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'ঈদুল ফিতর সেট আপ করুন' })).toBeInTheDocument()
    // The admin's language switch replaces the screen's own one.
    expect(screen.queryByRole('button', { name: 'English' })).toBeNull()
    const main = screen.getByRole('main')
    expect(main.textContent).not.toMatch(/[০-৯]/)
    expect(englishLeftovers(screenText(main))).toEqual([])
  })

  it('sets a festival up in Bangla and shows a refused setup in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(publisher()),
      'GET /storefront/festivals': ok([eid]),
      'GET /promotions': noPromotions,
      'POST /storefront/festivals/eid-ul-fitr/setup': fail(422, 'HOME_FULL', 'The home page already has the most sections it can hold. Remove one before adding the festival banner.'),
    })
    renderRoutes(routes, '/storefront/festivals')

    await user.click(await screen.findByRole('button', { name: 'ঈদুল ফিতর সেট আপ করুন' }))
    const dialog = await screen.findByRole('dialog', { name: 'ঈদুল ফিতর সেট আপ করুন' })
    expect(within(dialog).getByLabelText('শুরু')).toHaveValue('2028-02-17T00:00')
    expect(within(dialog).getByRole('checkbox', { name: 'একটি ঘোষণা বার' })).toBeChecked()
    expect(within(dialog).getByLabelText('উৎসবের পেজের ঠিকানা')).toHaveValue('eid-ul-fitr-2028')
    expect(englishLeftovers(screenText(dialog))).toEqual([])

    await user.click(within(dialog).getByRole('button', { name: 'খসড়া বানান' }))
    expect(await within(dialog).findByText(bn['errors.HOME_FULL'])).toBeInTheDocument()
  })
})

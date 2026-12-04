import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3a: the audit log and sign-ins in Bangla. Action codes and recorded values stay as recorded. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const entry = {
  id: 'al-1', action: 'user.updated', user_id: 'u-1', branch_id: null, subject_type: 'user', subject_id: 'u-2',
  old_values: { email: 'karim@corner.test' }, new_values: { email: 'karim.mia@corner.test' }, context: { via: 'web' },
  ip_address: '203.0.113.7', request_id: 'req-1', created_at: '2026-11-20T04:00:00Z',
}
const CHROME_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const activity = (overrides: Record<string, unknown>) => ({
  id: 'la-1', user_id: 'u-2', email: 'karim@corner.test', channel: 'session', succeeded: true, failure_reason: null,
  ip_address: '203.0.113.7', user_agent: CHROME_WINDOWS, created_at: '2026-11-20T04:00:00Z', ...overrides,
})

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=t'
})
afterEach(() => resetAdminLocale())

describe('Audit log in Bangla (BN3a)', () => {
  it('shows the change log and an entry’s details in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(makeCurrentUser()), 'GET /audit-logs': paged([entry]) })
    renderRoutes(routes, '/audit-log')

    expect(await screen.findByRole('heading', { name: 'অডিট লগ' })).toBeInTheDocument()
    expect(await screen.findByText('user.updated')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'কাজ' })).toHaveTextContent('সব কাজ')
    await user.click(screen.getByRole('button', { name: 'বিস্তারিত দেখুন' }))
    expect(screen.getByText('আগে')).toBeInTheDocument()
    expect(screen.getByText('রিকোয়েস্ট: req-1')).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('shows sign-ins in Bangla, and a refused list in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({
      'GET /auth/me': ok(makeCurrentUser()),
      'GET /login-activities': paged([activity({}), activity({ id: 'la-2', succeeded: false, failure_reason: 'invalid_credentials', channel: 'token' })]),
    })
    const { unmount } = renderRoutes(routes, '/audit-log/sign-ins')

    const table = await screen.findByRole('table', { name: 'সাইন ইন' })
    expect(within(table).getByText('সাইন ইন হয়েছে')).toBeInTheDocument()
    expect(within(table).getAllByText('Windows-এ Chrome')).toHaveLength(2)
    expect(within(table).getByText(/ডিভাইস টোকেন/)).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
    unmount()

    mockApi({ 'GET /auth/me': ok(makeCurrentUser()), 'GET /login-activities': fail(403, 'FORBIDDEN', 'This action is unauthorized.') })
    renderRoutes(routes, '/audit-log/sign-ins')
    expect(await screen.findByRole('alert')).toHaveTextContent(bn['errors.FORBIDDEN'])
  })
})

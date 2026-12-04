import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { paged, SMS_ADMIN, smsMessage, smsSettings } from '@/features/sms/test-data'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/**
 * BN3a: Settings → SMS in Bangla. Template texts, `{placeholder}` names (template syntax, e.g.
 * {name}, {total}), provider replies and sent message bodies are data and stay as they are; the
 * fixtures keep the rest free of English UI words.
 */

const templates = () => {
  const t = (en: string) => ({ enabled: true, en, bn: '' })
  return {
    order_placed: t('{shop}: order {order} received.'),
    order_confirmed: t('{shop}: thanks for order {order}.'),
    order_shipped: t('{shop}: order {order} shipped with {courier}.'),
    order_delivered: t('{shop}: order {order} delivered.'),
    order_cancelled: t('{shop}: order {order} called off.'),
    due_reminder: t('{shop}: please clear {due}. {link}'),
  }
}

/** Screen text without template placeholders (syntax, not UI words). */
const uiText = (root: HTMLElement) => screenText(root).replace(/\{[a-z_]+\}/g, '')

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=t'
})
afterEach(() => resetAdminLocale())

describe('SMS settings in Bangla (BN3a)', () => {
  it('shows the gateway, templates and message log in Bangla, and a refused test SMS', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    const settings = smsSettings({ is_enabled: true, driver: 'http', http_url: 'https://sms.example.com/send', ready: true, otp_ready: true, api_key_set: true, templates: templates(), default_templates: templates() })
    mockApi({
      'GET /auth/me': ok(SMS_ADMIN()),
      'GET /sms/settings': ok(settings),
      'GET /sms/messages': ok([smsMessage({ body: 'Corner Shop: order W-10025 received.', status: 'skipped', error: 'monthly_limit', attempts: 2, purpose: 'due_reminder' })], paged(1)),
      'POST /sms/test': fail(422, 'SMS_UNAVAILABLE', 'Text messages are not available right now.'),
    })
    renderRoutes(routes, '/settings/sms')

    expect(await screen.findByRole('heading', { name: 'SMS' })).toBeInTheDocument()
    expect(await screen.findByTestId('sms-usage')).toHaveTextContent('এই মাসে: 1,234টি পাঠানো হয়েছে, 5টি ব্যর্থ, 1,502টি SMS অংশ')
    expect(screen.getByTestId('sms-ready')).toHaveTextContent('পাঠানো হচ্ছে')
    expect(screen.getByRole('heading', { name: 'গেটওয়ে' })).toBeInTheDocument()
    expect(screen.getByLabelText('HTTP SMS গেটওয়ে')).toBeChecked()

    const placed = screen.getByTestId('template-order_placed')
    expect(within(placed).getByRole('heading', { name: 'অর্ডার দেওয়া হয়েছে' })).toBeInTheDocument()
    expect(screen.getByTestId('template-order_placed-en-count')).toHaveTextContent(/^উদাহরণের মান দিয়ে \d+ অক্ষর · 1টি SMS · GSM$/)
    expect(screen.getByTestId('template-order_placed-bn-count')).toHaveTextContent('ইংরেজি লেখাটি যাবে।')
    expect(within(placed).getByRole('button', { name: '“অর্ডার দেওয়া হয়েছে”-এর ইংরেজি লেখায় {name} বসান' })).toBeInTheDocument()
    expect(within(screen.getByTestId('template-due_reminder')).getByRole('heading', { name: 'বাকির রিমাইন্ডার' })).toBeInTheDocument()

    const log = (await screen.findByRole('table', { name: 'SMS বার্তা' }))
    expect(within(log).getByText('বাকির রিমাইন্ডার')).toBeInTheDocument()
    expect(within(log).getByText('বাদ পড়েছে')).toBeInTheDocument()
    expect(within(log).getByText('মাসিক সীমা শেষ')).toBeInTheDocument()
    expect(within(log).getByText('2 বার চেষ্টা')).toBeInTheDocument()
    expect(englishLeftovers(uiText(screen.getByRole('main')))).toEqual([])

    const testCard = screen.getByRole('heading', { name: 'টেস্ট SMS পাঠান' }).closest('[data-slot=card]') as HTMLElement
    await user.type(within(testCard).getByLabelText('মোবাইল নম্বর'), '1234')
    await user.click(within(testCard).getByRole('button', { name: 'টেস্ট SMS পাঠান' }))
    expect(within(testCard).getByText(bn['sms.test.phoneInvalid'])).toBeInTheDocument()
    await user.clear(within(testCard).getByLabelText('মোবাইল নম্বর'))
    await user.type(within(testCard).getByLabelText('মোবাইল নম্বর'), '01712345678')
    await user.click(within(testCard).getByRole('button', { name: 'টেস্ট SMS পাঠান' }))
    expect(await within(testCard).findByRole('alert')).toHaveTextContent(bn['sms.test.unavailable'])
  })

  it('checks the gateway form in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(SMS_ADMIN()),
      'GET /sms/settings': ok(smsSettings({ templates: templates(), default_templates: templates() })),
      'GET /sms/messages': ok([], paged(0)),
    })
    renderRoutes(routes, '/settings/sms')

    expect(await screen.findByText('SMS বন্ধ আছে। কাস্টমাররা অর্ডারের বার্তা বা সাইন ইন কোড পাবেন না।')).toBeInTheDocument()
    expect(screen.getByText('কোনো বার্তা নেই')).toBeInTheDocument()
    await user.click(screen.getByLabelText('SMS পাঠান'))
    await user.click(screen.getByLabelText('HTTP SMS গেটওয়ে'))
    await user.click(screen.getByRole('button', { name: 'প্যারামিটার যোগ করুন' }))
    expect(screen.getByRole('textbox', { name: 'অতিরিক্ত প্যারামিটার 1-এর নাম' })).toHaveAttribute('placeholder', 'নাম')
    expect(englishLeftovers(uiText(screen.getByRole('main')))).toEqual([])
    await user.click(screen.getByRole('button', { name: 'গেটওয়ে সেটিংস সেভ করুন' }))
    expect(await screen.findByText(bn['sms.validate.urlRequired'])).toBeInTheDocument()
  })
})

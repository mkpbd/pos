import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { appPage } from '@/features/app-designs/registry'
import type { SmsSettings } from '@/features/sms/api'
import { paged, SMS_ADMIN, smsSettings } from '@/features/sms/test-data'
import type { BuilderPage } from '@/storefront/builder/types'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/* U6: a design of the text message page leaves out settings of the gateway and texts nobody uses. */

type Field = Record<string, unknown>
const design = (of: Record<string, Field[]>) =>
  ({
    document: { id: 'd', key: 'app:settings.sms', title: '', version: 1, source: 'published' },
    sections: [{ id: 's_1', type: 'section', props: {}, style: {}, columns: [{ id: 'c_1', width: { base: 100 }, elements: Object.keys(appPage('settings.sms')!.parts).filter((id) => id !== 'page').map((id) => ({
      id: `e_${id}`, type: 'app_part', props: { part: `settings.sms:${id}`, fields: (of[id] ?? []).map((field) => ({ label: '', hidden: false, width: null, ...field })) }, style: {}, translations: {},
    })) }] }],
    media: {},
    data: {},
  }) as unknown as BuilderPage

const settings = smsSettings({ driver: 'http', http_url: 'https://sms.example.com', success_contains: 'OK', api_key_set: true, is_enabled: true, ready: true })
const HIDDEN = { gateway: [{ id: 'success_contains', hidden: true }, { id: 'api_key', hidden: true }, { id: 'http_url', hidden: true }], templates: [{ id: 'order_delivered' }, { id: 'order_confirmed', hidden: true }, { id: 'order_placed', label: 'Thank you for the order' }] }

function open(refuse?: Record<string, string[]>) {
  const sent: Partial<SmsSettings>[] = []
  mockApi({
    'GET /auth/me': ok({ ...SMS_ADMIN(), app_designs: { 'settings.sms': 1 } }),
    'GET /app-designs/settings.sms': () => ok(design(HIDDEN)),
    'GET /sms/settings': ok(settings),
    'GET /sms/messages': ok([], paged(0)),
    'PATCH /sms/settings': (init) => {
      sent.push(JSON.parse(String(init.body)) as Partial<SmsSettings>)
      return refuse ? fail(422, 'VALIDATION_FAILED', 'The given data was invalid.', refuse) : ok({ ...settings, ...sent.at(-1) })
    },
  })
  renderRoutes(routes, '/settings/sms')
  return sent
}

describe('a design of the text message page (U6)', () => {
  beforeEach(() => {
    document.cookie = 'XSRF-TOKEN=t'
  })

  it('has its words and order; what it leaves out keeps what is saved', async () => {
    const user = userEvent.setup()
    const sent = open()
    expect(await screen.findByRole('heading', { name: 'Thank you for the order' })).toBeInTheDocument()
    expect(screen.queryByTestId('template-order_confirmed')).toBeNull()
    const texts = screen.getAllByTestId(/^template-[a-z_]+$/).map((one) => one.dataset.testid)
    expect(texts[0]).toBe('template-order_delivered')
    expect(texts.indexOf('template-order_placed')).toBeGreaterThan(0)
    // The address of the gateway is needed, whatever a design says.
    expect(screen.getByLabelText('Gateway address')).toHaveValue('https://sms.example.com')
    expect(screen.queryByLabelText('API key')).toBeNull()

    await user.click(screen.getByRole('switch', { name: 'Send “Thank you for the order”' }))
    await user.click(screen.getByRole('button', { name: 'Save templates' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toEqual({ templates: { ...settings.templates, order_placed: { ...settings.templates.order_placed, enabled: false } } })
  })

  it('what it leaves out shows once the server refuses it', async () => {
    const user = userEvent.setup()
    const sent = open({ success_contains: ['Too short.'], api_key: ['The key is wrong.'], 'templates.order_confirmed.en': ['Write a text.'] })
    await user.click(await screen.findByRole('switch', { name: 'Send “Order delivered”' }))
    await user.click(screen.getByRole('button', { name: 'Save templates' }))
    const text = await screen.findByTestId('template-order_confirmed')
    expect(within(text).getByText('Write a text.')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Monthly limit (messages)'), '500')
    await user.click(screen.getByRole('button', { name: 'Save gateway settings' }))
    expect(await screen.findByText('Too short.')).toBeInTheDocument()
    expect(screen.getByLabelText('API key')).toHaveAccessibleDescription('The key is wrong.')
    expect(sent).toHaveLength(2)
  })
})

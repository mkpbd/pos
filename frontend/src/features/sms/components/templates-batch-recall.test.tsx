import { screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { SmsTemplates } from '@/features/sms/api'
import { defaultTemplates, paged, SMS_ADMIN, smsMessage, smsSettings } from '@/features/sms/test-data'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/* SC6 §4.7: Settings → SMS lists the "Batch recall" template when the server has it, with {shop} {product} {batch} {shop_phone}. */

const batchRecall = { enabled: true, en: '{shop}: {product} batch {batch} is recalled. Please stop using it and call {shop_phone}.', bn: '' }
const withRecall = (): SmsTemplates => ({ ...defaultTemplates(), batch_recall: batchRecall })
const PLACEHOLDERS = ['shop', 'name', 'order', 'invoice', 'due', 'total', 'link', 'courier', 'tracking', 'tracking_link', 'product', 'batch', 'shop_phone']

const templatesCard = async () => (await screen.findByRole('heading', { name: 'Message templates' })).closest('[data-slot=card]') as HTMLElement

describe('SMS → Batch recall template', () => {
  beforeEach(() => {
    document.cookie = 'XSRF-TOKEN=t'
  })

  it('shows it with its own placeholders, keeps them off the order templates, and names the purpose in the log', async () => {
    mockApi({
      'GET /auth/me': ok(SMS_ADMIN()),
      'GET /sms/settings': ok(smsSettings({ templates: withRecall(), default_templates: withRecall(), placeholders: PLACEHOLDERS })),
      'GET /sms/messages': ok([smsMessage({ purpose: 'batch_recall', related: { type: 'batch', id: 'bt-1' } })], paged(1)),
    })
    renderRoutes(routes, '/settings/sms')

    const card = await templatesCard()
    const recall = within(card).getByTestId('template-batch_recall')
    expect(within(recall).getByRole('heading', { name: 'Batch recall' })).toBeInTheDocument()
    expect(within(recall).getAllByRole('button', { name: /^Insert \{/ }).map((b) => b.textContent)).toEqual(['{shop}', '{product}', '{batch}', '{shop_phone}'])
    expect(within(within(card).getByTestId('template-order_placed')).queryByRole('button', { name: /Insert \{product\}/ })).not.toBeInTheDocument()
    expect(await screen.findByText('Batch recall', { selector: 'td *, td' })).toBeInTheDocument()
  })

  it('is left out when the server has no batch recall template', async () => {
    mockApi({
      'GET /auth/me': ok(SMS_ADMIN()),
      'GET /sms/settings': ok(smsSettings()),
      'GET /sms/messages': ok([], paged(0)),
    })
    renderRoutes(routes, '/settings/sms')
    const card = await templatesCard()
    expect(within(card).queryByTestId('template-batch_recall')).not.toBeInTheDocument()
  })
})

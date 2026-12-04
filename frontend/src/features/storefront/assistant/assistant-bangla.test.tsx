import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { assistantProblems, toolLabel } from './model'

/**
 * BN3b: Online store → Assistant in Bangla — settings, summary, chats and the transcript drawer.
 * What shoppers wrote and what the assistant answered are data and stay as sent; the fixtures keep
 * them free of English UI words. The assistant's name ("Shop assistant") is a saved setting (data).
 */

afterEach(() => resetAdminLocale())

const manager = () => makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage'], ai_enabled: true })
const page = (total: number) => ({ pagination: { current_page: 1, per_page: 20, total, last_page: 1 } })

const settings = {
  is_enabled: true, site_name: 'Corner Shop', meta_description: null, fulfilment_store_id: null, whatsapp_number: '8801712345678', updated_at: '2026-11-20T10:00:00Z',
  assistant: { enabled: true, name: 'Rupa', greeting: null, daily_conversation_limit: 200, handoff: 'whatsapp', translations: { bn: { greeting: null } } },
}

const summary = { conversations: 12, messages: 48, handed_off: 3, handed_off_share: 0.25, unavailable: 1, limit: 2, budget: 0, top_tools: [{ name: 'search_products', count: 20 }, { name: 'store_policies', count: 7 }] }

const chat = (over: Record<string, unknown> = {}) => ({
  id: 'c-1', started_at: '2026-11-20T08:00:00Z', last_message_at: '2026-11-20T08:05:00Z', language: 'bn', signed_in: false, customer_name: null,
  message_count: 2, handed_off: true, status: 'closed', preview: 'সিলেটে ডেলিভারি চার্জ কত?', ...over,
})

const transcript = {
  ...chat(),
  messages: [
    { id: 'm-1', role: 'user', text: 'সিলেটে ডেলিভারি চার্জ কত?', tools: [], status: 'ok', created_at: '2026-11-20T08:00:00Z' },
    { id: 'm-2', role: 'assistant', text: 'ঢাকার বাইরে ৳120।', tools: ['store_policies'], status: 'budget', created_at: '2026-11-20T08:00:05Z' },
  ],
}

const base = (over: Record<string, unknown> = {}) => ({
  'GET /auth/me': ok(manager()),
  'GET /storefront/settings': ok(settings),
  'GET /storefront/assistant/summary': ok(summary),
  'GET /storefront/assistant/conversations': ok([chat()], page(1)),
  'GET /storefront/assistant/conversations/c-1': ok(transcript),
  ...over,
})

describe('Shop assistant in Bangla (BN3b)', () => {
  it('shows the settings, summary and chats in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi(base())
    renderRoutes(routes, '/storefront/assistant')

    expect(await screen.findByRole('heading', { name: 'শপ অ্যাসিস্ট্যান্ট' })).toBeInTheDocument()
    expect(screen.getByText(/কথোপকথন 30 দিন রাখা হয়।/)).toBeInTheDocument()
    expect(await screen.findByRole('form', { name: 'অ্যাসিস্ট্যান্টের সেটিংস' })).toBeInTheDocument()
    expect(screen.getByTestId('assistant-state')).toHaveTextContent('চালু')
    expect(screen.getByLabelText('দিনে নতুন চ্যাট')).toHaveValue(200)
    expect(screen.getByText(/\(1–2000\)/)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'হোয়াটসঅ্যাপ চ্যাট' })).toBeChecked()
    // The saved name is data.
    expect(screen.getByLabelText('অ্যাসিস্ট্যান্টের নাম')).toHaveValue('Rupa')

    const cards = await screen.findByTestId('assistant-summary')
    expect(cards).toHaveTextContent('48টি বার্তা')
    expect(cards).toHaveTextContent('1টি AI পাওয়া যায়নি · 2টি সীমা পূর্ণ')
    expect(cards).toHaveTextContent('পণ্য খোঁজা হয়েছে')

    const table = await screen.findByRole('table', { name: 'অ্যাসিস্ট্যান্টের চ্যাট' })
    const row = within(table).getByTestId('chat-c-1')
    expect(row).toHaveTextContent('সিলেটে ডেলিভারি চার্জ কত?')
    expect(row).toHaveTextContent('অতিথি')
    expect(row).toHaveTextContent('বাংলা')
    expect(row).toHaveTextContent('হ্যাঁ')
    expect(row.textContent).toMatch(/20 নভে/)
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('opens a chat in Bangla: who wrote, lookups and a standard reply', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi(base())
    renderRoutes(routes, '/storefront/assistant')

    await user.click(await screen.findByRole('button', { name: /চ্যাটটি পড়ুন$/ }))
    const sheet = await screen.findByRole('dialog', { name: /-এর চ্যাট$/ })
    const reply = await within(sheet).findByTestId('message-m-2')
    expect(reply).toHaveTextContent('অ্যাসিস্ট্যান্ট')
    expect(reply).toHaveTextContent('AI বরাদ্দ শেষ')
    expect(within(reply).getByRole('list', { name: 'এই উত্তরের জন্য যে তথ্য দেখা হয়েছে' })).toHaveTextContent('স্টোরের নিয়ম')
    expect(within(sheet).getByTestId('message-m-1')).toHaveTextContent('কাস্টমার')
    expect(englishLeftovers(screenText(sheet))).toEqual([])
  })

  it('shows a failed save in Bangla and checks the form in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi(base({ 'PATCH /storefront/settings': fail(403, 'FORBIDDEN', 'This action is unauthorized.') }))
    renderRoutes(routes, '/storefront/assistant')

    const name = await screen.findByLabelText('অ্যাসিস্ট্যান্টের নাম')
    await user.clear(name)
    await user.click(screen.getByRole('button', { name: 'অ্যাসিস্ট্যান্টের সেটিংস সেভ করুন' }))
    expect(await screen.findByText(bn['storeAssistant.problem.nameRequired'])).toBeInTheDocument()

    await user.type(name, 'Rupa 2')
    await user.click(screen.getByRole('button', { name: 'অ্যাসিস্ট্যান্টের সেটিংস সেভ করুন' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(bn['errors.FORBIDDEN'])
  })

  it('words checks and lookups in Bangla (English stays as before)', async () => {
    expect(toolLabel('order_status')).toBe('Order status')
    await setAdminLocale('bn')
    expect(toolLabel('order_status')).toBe('অর্ডারের অবস্থা')
    expect(toolLabel('new_tool')).toBe('New tool')
    const values = { enabled: true, name: 'Rupa', greeting: '', greeting_bn: '', daily_conversation_limit: 0, handoff: 'whatsapp' as const }
    expect(assistantProblems(values, false)).toEqual({ daily_conversation_limit: '1 থেকে 2000-এর মধ্যে একটি পূর্ণ সংখ্যা লিখুন।', handoff: bn['storeAssistant.problem.noWhatsapp'] })
  })
})

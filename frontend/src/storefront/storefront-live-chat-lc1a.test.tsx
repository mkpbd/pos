import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { bn } from './i18n/bn'
import type { LiveChatMessage } from './live-chat/api'
import { LIVE_CHAT_SEEN_KEY, LIVE_CHAT_TOKEN_KEY } from './live-chat/chat-store'
import { LIVE_CHAT_ATTRIBUTE } from './live-chat/launcher'
import { CLOSED_EVERY, OPEN_EVERY } from './live-chat/use-live-chat'
import { storefrontRoutes } from './routes'
import { bilingualBootstrap, bootstrapFixture, cartFixture, customerFixture, resetLocale, tEn } from './test-fixtures'
import type { StorefrontBootstrap } from './types'

/** LC1a: the store's live chat with staff, against a small server that keeps one chat. */

type Reply = ReturnType<typeof ok>
type Sent = { token: string | null; body: Record<string, unknown> }

const withChat = (base: StorefrontBootstrap = bootstrapFixture(), greeting: string | null = null): StorefrontBootstrap => ({ ...base, live_chat: { enabled: true, greeting } })

function server({ bootstrap = withChat(), customer = null as unknown, messages = [] as LiveChatMessage[], owner = null as string | null } = {}) {
  const state = {
    owner,
    status: 'open' as 'open' | 'closed',
    messages: [...messages],
    sent: [] as Sent[],
    asked: [] as { token: string | null; after: string | null }[],
    /** The next sends get these instead of an answer. */
    refuse: [] as Reply[],
  }
  const token = (init: RequestInit) => new Headers(init.headers).get('X-Chat-Token')
  const view = (after: number): Reply => ok({ chat: state.owner ? { status: state.status, name: 'Rina' } : null, messages: state.owner ? state.messages.filter((m) => m.position > after) : [] })
  const add = (role: LiveChatMessage['role'], text: string) => {
    const position = state.messages.length + 1
    state.messages.push({ id: `m-${position}`, position, role, text, created_at: '2026-12-27T10:00:00Z' })
  }
  mockApi({
    'GET /store/bootstrap': ok(bootstrap),
    'GET /store/account/me': ok(customer),
    'GET /store/cart': ok(cartFixture()),
    'GET /store/wishlist': ok({ items: [] }),
    'GET /store/builder/popups': ok({ popups: [], never_on: [] }),
    'GET /store/homepage': ok({ sections: [], preview: false }),
    'POST /store/visits': ok({ recorded: true }),
    'GET /store/live-chat': (init, url) => {
      state.asked.push({ token: token(init), after: url.searchParams.get('after') })
      return state.owner && (state.owner === token(init) || customer) ? view(Number(url.searchParams.get('after') ?? 0)) : ok({ chat: null, messages: [] })
    },
    'POST /store/live-chat/messages': (init) => {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      state.sent.push({ token: token(init), body })
      const refused = state.refuse.shift()
      if (refused) return refused
      state.owner ??= token(init)
      state.status = 'open'
      add('shopper', String(body.message))
      return view(Number(body.after))
    },
  })
  return { state, add }
}

const button = () => screen.findByTestId('live-chat-launcher')
const log = () => within(screen.getByTestId('live-chat-messages'))
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

let user: ReturnType<typeof userEvent.setup>
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
})
afterEach(() => {
  vi.useRealTimers()
  resetLocale()
  localStorage.clear()
  document.documentElement.removeAttribute(LIVE_CHAT_ATTRIBUTE)
})

async function open() {
  await user.click(await button())
  return screen.findByRole('dialog', { name: /Chat with/ })
}

describe('the live chat button (LC1a)', () => {
  it('is there only while live chat is on, and never in a preview', async () => {
    server({ bootstrap: bootstrapFixture() })
    const off = renderRoutes(storefrontRoutes, '/')
    await screen.findByRole('contentinfo')
    expect(screen.queryByTestId('live-chat-launcher')).toBeNull()
    off.unmount()

    server({ bootstrap: { ...withChat(), preview: true } })
    const preview = renderRoutes(storefrontRoutes, '/')
    await screen.findByRole('contentinfo')
    expect(screen.queryByTestId('live-chat-launcher')).toBeNull()
    preview.unmount()

    const { state } = server()
    renderRoutes(storefrontRoutes, '/')
    expect(await button()).toHaveAccessibleName(tEn('livechat.launcher'))
    expect(document.documentElement).toHaveAttribute(LIVE_CHAT_ATTRIBUTE)
    // Nobody asks for a chat that was never begun.
    await tick(CLOSED_EVERY * 2)
    expect(state.asked).toHaveLength(0)
  })
})

describe('a guest’s chat (LC1a)', () => {
  it('asks for a name and a number, then sends and shows the answer', async () => {
    const { state, add } = server({ bootstrap: withChat(bootstrapFixture(), 'Welcome to Berry Kids!') })
    renderRoutes(storefrontRoutes, '/')
    const panel = await open()
    expect(await within(panel).findByText('Welcome to Berry Kids!')).toBeInTheDocument()

    await user.type(within(panel).getByRole('textbox', { name: 'Your message' }), 'Do you have size 6?')
    await user.click(within(panel).getByRole('button', { name: 'Send' }))
    expect(within(panel).getByText('Enter your name.')).toBeInTheDocument()
    expect(within(panel).getByRole('textbox', { name: 'Your name' })).toHaveFocus()
    expect(within(panel).getByRole('textbox', { name: 'Mobile number' })).toHaveAccessibleDescription('Enter your mobile number.')
    expect(state.sent).toHaveLength(0)

    // The server refuses the number: said at the field, and the message is still in the box.
    state.refuse.push(fail(422, 'VALIDATION_FAILED', 'Invalid', { phone: ['Bad number.'] }))
    await user.type(within(panel).getByRole('textbox', { name: 'Your name' }), 'Rina')
    await user.type(within(panel).getByRole('textbox', { name: 'Mobile number' }), '123')
    await user.click(within(panel).getByRole('button', { name: 'Send' }))
    expect(await within(panel).findByText(/Enter a Bangladeshi mobile number/)).toBeInTheDocument()
    expect(within(panel).getByRole('textbox', { name: 'Your message' })).toHaveValue('Do you have size 6?')

    await user.clear(within(panel).getByRole('textbox', { name: 'Mobile number' }))
    await user.type(within(panel).getByRole('textbox', { name: 'Mobile number' }), '01712345678')
    await user.click(within(panel).getByRole('button', { name: 'Send' }))
    expect(await log().findByText('Do you have size 6?')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByTestId('live-chat-guest')).toBeNull())
    expect(state.sent.at(-1)!.body).toMatchObject({ message: 'Do you have size 6?', name: 'Rina', phone: '01712345678', language: 'en' })
    expect(state.sent.at(-1)!.token).toMatch(/^[0-9a-f]{64}$/)
    expect(localStorage.getItem(LIVE_CHAT_TOKEN_KEY)).toBe(state.sent.at(-1)!.token)

    // The answer comes by itself; only what is new is asked for.
    add('staff', 'Yes, in blue.')
    await tick(OPEN_EVERY + 100)
    expect(await log().findByText('Yes, in blue.')).toBeInTheDocument()
    expect(state.asked.at(-1)!.after).toBe('1')
    expect(screen.getByTestId('live-chat-announcer')).toHaveTextContent('Staff answered: Yes, in blue.')
    expect(log().getAllByRole('listitem')).toHaveLength(2)
  })

  it('sends a message again under the same number, so it is never there twice', async () => {
    const { state } = server({ customer: customerFixture() })
    renderRoutes(storefrontRoutes, '/')
    const panel = await open()
    state.refuse.push(fail(500, 'SERVER_ERROR'))
    // Signed in: no name or number asked.
    expect(screen.queryByTestId('live-chat-guest')).toBeNull()
    await user.type(within(panel).getByRole('textbox', { name: 'Your message' }), 'Hello{Enter}')
    expect(await within(panel).findByRole('alert')).toHaveTextContent('Not sent.')
    await user.click(within(panel).getByRole('button', { name: 'Send again' }))
    await waitFor(() => expect(within(panel).queryByRole('alert')).toBeNull())
    expect(state.sent).toHaveLength(2)
    expect(state.sent[0]!.body.client_id).toBe(state.sent[1]!.body.client_id)
    expect(state.sent[0]!.body).not.toHaveProperty('name')
    expect(log().getAllByText('Hello')).toHaveLength(1)
  })

  it('says when chat was switched off or there are too many messages', async () => {
    const { state } = server({ customer: customerFixture() })
    renderRoutes(storefrontRoutes, '/')
    const panel = await open()
    state.refuse.push(fail(409, 'LIVE_CHAT_OFF'), fail(429, 'TOO_MANY_REQUESTS'))
    await user.type(within(panel).getByRole('textbox', { name: 'Your message' }), 'Hello{Enter}')
    expect(await within(panel).findByRole('alert')).toHaveTextContent('Chat is closed at the moment.')
    await user.click(within(panel).getByRole('button', { name: 'Send again' }))
    await waitFor(() => expect(within(panel).getByRole('alert')).toHaveTextContent('Too many messages.'))
  })
})

describe('a chat this browser already has (LC1a)', () => {
  const TOKEN = 'a'.repeat(64)
  const old: LiveChatMessage[] = [
    { id: 'm-1', position: 1, role: 'shopper', text: 'Hello', created_at: '2026-12-27T09:00:00Z' },
    { id: 'm-2', position: 2, role: 'staff', text: 'Hi Rina!', created_at: '2026-12-27T09:01:00Z' },
  ]

  it('counts new answers on the button while closed, and opening it reads them', async () => {
    localStorage.setItem(LIVE_CHAT_TOKEN_KEY, TOKEN)
    localStorage.setItem(LIVE_CHAT_SEEN_KEY, '2')
    const { state, add } = server({ owner: TOKEN, messages: old })
    renderRoutes(storefrontRoutes, '/')
    await button()
    await waitFor(() => expect(state.asked).not.toHaveLength(0))
    expect(state.asked[0]!.token).toBe(TOKEN)
    expect(screen.queryByTestId('live-chat-unread')).toBeNull()

    add('staff', 'It is back in stock.')
    await tick(CLOSED_EVERY + 100)
    expect(await screen.findByTestId('live-chat-unread')).toHaveTextContent('1')
    expect(await button()).toHaveAccessibleName('Chat with our staff: 1 new message')

    const panel = await open()
    expect(log().getAllByRole('listitem')).toHaveLength(3)
    await waitFor(() => expect(localStorage.getItem(LIVE_CHAT_SEEN_KEY)).toBe('3'))
    await user.click(within(panel).getByRole('button', { name: 'Close chat' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByTestId('live-chat-unread')).toBeNull()
    expect(await button()).toHaveFocus()
  })

  it('tells that the chat was closed, and writing opens it again', async () => {
    localStorage.setItem(LIVE_CHAT_TOKEN_KEY, TOKEN)
    const { state } = server({ owner: TOKEN, messages: old })
    state.status = 'closed'
    renderRoutes(storefrontRoutes, '/')
    const panel = await open()
    expect(await within(panel).findByText('This chat was closed. Write again to go on.')).toBeInTheDocument()
    await user.type(within(panel).getByRole('textbox', { name: 'Your message' }), 'One more thing{Enter}')
    await waitFor(() => expect(within(panel).queryByText('This chat was closed. Write again to go on.')).toBeNull())
    expect(state.sent[0]!.token).toBe(TOKEN)
  })

  it('forgets a chat that is not (or no longer) this visitor’s and starts a new one', async () => {
    localStorage.setItem(LIVE_CHAT_TOKEN_KEY, TOKEN)
    const { state } = server()
    renderRoutes(storefrontRoutes, '/')
    await waitFor(() => expect(localStorage.getItem(LIVE_CHAT_TOKEN_KEY)).toBeNull())
    const panel = await open()
    await user.type(await within(panel).findByRole('textbox', { name: 'Your name' }), 'Rina')
    await user.type(within(panel).getByRole('textbox', { name: 'Mobile number' }), '01712345678')
    await user.type(within(panel).getByRole('textbox', { name: 'Your message' }), 'Hello{Enter}')
    expect(await log().findByText('Hello')).toBeInTheDocument()
    expect(state.sent[0]!.token).not.toBe(TOKEN)
  })
})

describe('live chat elsewhere (LC1a)', () => {
  it('opens from the shop assistant’s “Chat with our staff”', async () => {
    server({ bootstrap: { ...withChat(), assistant: { enabled: true, name: 'Berry helper', greeting: 'Hi!', handoff: 'none', handoff_url: null } } })
    renderRoutes(storefrontRoutes, '/')
    await user.click(await screen.findByRole('button', { name: /Ask Berry helper/ }))
    // The dialog takes the pointer a moment after it shows.
    const staff = await screen.findByTestId('assistant-live-chat')
    await waitFor(() => user.click(staff))
    expect(await screen.findByTestId('live-chat-panel')).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1))
  })

  it('is in Bangla on a Bangla page, and says the language', async () => {
    const { state } = server({ bootstrap: withChat(bilingualBootstrap({ default_locale: 'bn' })) })
    renderRoutes(storefrontRoutes, '/')
    await user.click(await button())
    const panel = await screen.findByTestId('live-chat-panel')
    expect(within(panel).getByText(bn['livechat.greeting'])).toBeInTheDocument()
    await user.type(await within(panel).findByRole('textbox', { name: bn['livechat.name'] }), 'রিনা')
    await user.type(within(panel).getByRole('textbox', { name: bn['livechat.phone'] }), '01712345678')
    await user.type(within(panel).getByRole('textbox', { name: bn['livechat.input'] }), 'সাইজ ৬ আছে?{Enter}')
    await waitFor(() => expect(state.sent[0]?.body.language).toBe('bn'))
  })
})

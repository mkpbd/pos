import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { bn } from './i18n/bn'
import type { AccountChatRow, ChatCard, LiveChatMessage } from './live-chat/api'
import { LIVE_CHAT_TOKEN_KEY } from './live-chat/chat-store'
import { LIVE_CHAT_ATTRIBUTE } from './live-chat/launcher'
import { storefrontRoutes } from './routes'
import { bilingualBootstrap, bootstrapFixture, cartFixture, customerFixture, resetLocale } from './test-fixtures'
import type { StoreLiveChatBootstrap, StorefrontBootstrap } from './types'

/** LC1b: cards, pictures, opening hours and the shopper's own chats in My account. */

vi.mock('@/lib/shrink-picture', () => ({
  PICTURE_TYPES: 'image/jpeg',
  shrinkPicture: async (file: File) => (file.type.startsWith('image/') ? new File(['small'], 'picture.jpg', { type: 'image/jpeg' }) : null),
}))

const TOKEN = 'b'.repeat(64)
const message = (position: number, role: LiveChatMessage['role'], text: string, card: ChatCard | null = null): LiveChatMessage => ({ id: `m-${position}`, position, role, text, card, created_at: '2026-12-27T09:00:00Z' })
const product: ChatCard = { type: 'product', product: { slug: 'blue-shirt', name: 'Blue shirt', image_url: null, price: '450.00', price_max: null, regular_price: '500.00', currency: 'BDT', in_stock: false } }
const order = (own: boolean): ChatCard => ({ type: 'order', order: { number: own ? 'W-1001' : '…001', status: 'shipped', status_label: 'Shipped', fulfilment: 'pickup', placed_at: '2026-12-20T09:00:00Z', own } })

const chatRow = (overrides: Partial<AccountChatRow> = {}): AccountChatRow => ({ id: 'ch-1', status: 'open', started_at: '2026-12-26T09:00:00Z', last_message_at: '2026-12-27T09:00:00Z', preview: 'Yes, in blue.', last_role: 'staff', last_card: null, ...overrides })

function server({
  liveChat = {} as Partial<StoreLiveChatBootstrap>,
  bootstrap = bootstrapFixture() as StorefrontBootstrap,
  customer = null as unknown,
  messages = [] as LiveChatMessage[],
  opening = { open: true, opens_at: null as string | null },
  chats = [chatRow()],
} = {}) {
  const state = { messages, sent: [] as Record<string, unknown>[], refuse: [] as ReturnType<typeof ok>[], threads: [] as string[] }
  mockApi({
    'GET /store/bootstrap': ok({ ...bootstrap, live_chat: { enabled: true, greeting: null, ...liveChat } }),
    'GET /store/account/me': ok(customer),
    'GET /store/account/orders': ok([], { pagination: { current_page: 1, per_page: 10, total: 0, last_page: 1 } }),
    'GET /store/cart': ok(cartFixture()),
    'GET /store/wishlist': ok({ items: [] }),
    'GET /store/builder/popups': ok({ popups: [], never_on: [] }),
    'GET /store/homepage': ok({ sections: [], preview: false }),
    'POST /store/visits': ok({ recorded: true }),
    'GET /store/live-chat': (_, url) => ok({ chat: state.messages.length > 0 ? { status: 'open', name: 'Rina' } : null, messages: state.messages.filter((m) => m.position > Number(url.searchParams.get('after') ?? 0)), ...opening }),
    'POST /store/live-chat/messages': (init) => {
      const body = init.body instanceof FormData ? Object.fromEntries(init.body) : (JSON.parse(String(init.body)) as Record<string, unknown>)
      state.sent.push(body)
      const refused = state.refuse.shift()
      if (refused) return refused
      const next = message(state.messages.length + 1, 'shopper', String(body.message), body.image ? { type: 'image', image: { url: '/pic.jpg', width: 40, height: 30 } } : null)
      state.messages = [...state.messages, next]
      return ok({ chat: { status: 'open', name: 'Rina' }, messages: [next], ...opening })
    },
    'GET /store/account/live-chats': (_, url) => ok(chats, { pagination: { current_page: Number(url.searchParams.get('page') ?? 1), per_page: 10, total: chats.length, last_page: 1 } }),
    'GET /store/account/live-chats/ch-1': (_, url) => {
      state.threads.push(url.search)
      const before = url.searchParams.get('before')
      const { preview: _p, last_role: _r, last_card: _c, ...chat } = chatRow()
      return ok({ ...chat, messages: before ? [message(1, 'shopper', 'The very first')] : [message(2, 'shopper', 'Is it in blue?'), message(3, 'staff', '', product)], has_older: !before })
    },
    'GET /store/account/live-chats/other': fail(404, 'NOT_FOUND', 'Not found.'),
  })
  return state
}

afterEach(() => {
  resetLocale()
  localStorage.clear()
  document.documentElement.removeAttribute(LIVE_CHAT_ATTRIBUTE)
})

async function open() {
  await userEvent.click(await screen.findByTestId('live-chat-launcher'))
  return screen.findByTestId('live-chat-panel')
}
const upload = (file: File) => userEvent.setup({ applyAccept: false }).upload(screen.getByTestId('live-chat-file'), file)

describe('cards in the live chat (LC1b)', () => {
  it('shows a product, an own order, someone’s order and what is gone', async () => {
    localStorage.setItem(LIVE_CHAT_TOKEN_KEY, TOKEN)
    server({ messages: [message(1, 'staff', 'This one?', product), message(2, 'staff', '', order(true)), message(3, 'staff', '', order(false)), message(4, 'staff', '', { type: 'product', product: null })] })
    renderRoutes(storefrontRoutes, '/')
    const panel = await open()
    const link = await within(panel).findByTestId('live-chat-product')
    expect(link).toHaveAttribute('href', '/product/blue-shirt')
    expect(link).toHaveTextContent(/Blue shirt.*450\.00.*500\.00.*Sold out/)
    const [own, other] = within(panel).getAllByTestId('live-chat-order')
    // A pickup order that is ready, not "shipped".
    expect(own).toHaveTextContent('Order W-1001Ready for pickup')
    expect(own).toHaveAttribute('href', '/account/orders/W-1001')
    expect(other).toHaveTextContent('Order …001')
    expect(other!.tagName).toBe('SPAN')
    expect(within(panel).getByText('This product is no longer in the store.')).toBeInTheDocument()
    expect(screen.getByTestId('live-chat-announcer')).toHaveTextContent('Staff answered: Product')
  })
})

describe('a picture from the shopper (LC1b)', () => {
  it('waits beside the words, and goes with them', async () => {
    const state = server({ customer: customerFixture() })
    renderRoutes(storefrontRoutes, '/')
    const panel = await open()
    await waitFor(() => expect(within(panel).getByRole('button', { name: 'Send a picture' })).toBeEnabled())
    await upload(new File(['x'], 'notes.txt', { type: 'text/plain' }))
    expect(await within(panel).findByRole('alert')).toHaveTextContent('This file is not a picture we can read.')

    await upload(new File(['a big one'], 'me.png', { type: 'image/png' }))
    expect(await within(panel).findByRole('img', { name: 'Picture to send' })).toBeInTheDocument()
    expect(within(panel).queryByRole('alert')).toBeNull()
    await userEvent.click(within(panel).getByRole('button', { name: 'Remove the picture' }))
    expect(within(panel).getByRole('button', { name: 'Send' })).toBeDisabled()

    await upload(new File(['a big one'], 'me.png', { type: 'image/png' }))
    await userEvent.click(await within(panel).findByRole('button', { name: 'Send' }))
    await waitFor(() => expect(within(panel).getByRole('img', { name: 'Picture in the chat' })).toHaveAttribute('src', '/pic.jpg'))
    expect(state.sent[0]).toMatchObject({ message: '', language: 'en' })
    expect((state.sent[0]!.image as File).name).toBe('picture.jpg')
    expect(within(panel).queryByRole('img', { name: 'Picture to send' })).toBeNull()
  })

  it('comes back into the box when a name is missing, and can be given up when refused', async () => {
    const state = server({ customer: customerFixture() })
    renderRoutes(storefrontRoutes, '/')
    const panel = await open()
    await waitFor(() => expect(within(panel).getByRole('button', { name: 'Send a picture' })).toBeEnabled())
    state.refuse.push(fail(422, 'VALIDATION_FAILED', 'Invalid', { name: ['Required.'] }), fail(422, 'VALIDATION_FAILED', 'Invalid', { image: ['No.'] }))
    await upload(new File(['x'], 'me.png', { type: 'image/png' }))
    await userEvent.click(await within(panel).findByRole('button', { name: 'Send' }))
    expect(await within(panel).findByTestId('live-chat-guest')).toBeInTheDocument()
    expect(within(panel).getByRole('img', { name: 'Picture to send' })).toBeInTheDocument()

    await userEvent.type(within(panel).getByRole('textbox', { name: 'Your name' }), 'Rina')
    await userEvent.type(within(panel).getByRole('textbox', { name: 'Mobile number' }), '01712345678')
    await userEvent.click(within(panel).getByRole('button', { name: 'Send' }))
    expect(await within(panel).findByText('This picture cannot be sent.')).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Send again' })).toBeNull()
    await userEvent.click(within(panel).getByRole('button', { name: 'Remove' }))
    expect(within(panel).queryByText('This picture cannot be sent.')).toBeNull()
  })
})

describe('outside the opening hours (LC1b)', () => {
  it('says so with the shop’s words, and a message can be left', async () => {
    const state = server({ customer: customerFixture(), liveChat: { open: false, away_message: 'Back in the morning.' }, opening: { open: false, opens_at: '2026-12-28T09:00:00+06:00' } })
    renderRoutes(storefrontRoutes, '/')
    const panel = await open()
    expect(within(panel).getByTestId('live-chat-away')).toHaveTextContent('Back in the morning.')
    await waitFor(() => expect(within(panel).getByTestId('live-chat-away')).toHaveTextContent(/We are back .*2026/))
    await userEvent.type(within(panel).getByRole('textbox', { name: 'Your message' }), 'Call me{Enter}')
    await waitFor(() => expect(state.sent).toHaveLength(1))
  })

  it('goes by what the server says now, not when the page was loaded', async () => {
    server({ customer: customerFixture(), liveChat: { open: false } })
    renderRoutes(storefrontRoutes, '/')
    await open()
    await waitFor(() => expect(screen.queryByTestId('live-chat-away')).toBeNull())
  })
})

describe('chats in My account (LC1b)', () => {
  it('lists the shopper’s chats and shows one, older messages on demand', async () => {
    const state = server({ customer: customerFixture() })
    renderRoutes(storefrontRoutes, '/account')
    const nav = await screen.findByRole('navigation', { name: 'Account' })
    await userEvent.click(within(nav).getByRole('link', { name: 'Chats' }))
    const link = await screen.findByRole('link', { name: /Yes, in blue\./ })
    expect(link).toHaveTextContent('Staff:')
    expect(link).toHaveTextContent('Open')
    await userEvent.click(link)
    const thread = await screen.findByRole('region', { name: 'Messages' })
    expect(within(thread).getByText('Is it in blue?')).toBeInTheDocument()
    expect(within(thread).getByTestId('live-chat-product')).toBeInTheDocument()
    await userEvent.click(within(thread).getByRole('button', { name: 'Show older messages' }))
    expect(await within(thread).findByText('The very first')).toBeInTheDocument()
    expect(within(thread).getAllByRole('listitem')[0]).toHaveTextContent('The very first')
    expect(state.threads).toEqual([expect.not.stringContaining('before'), expect.stringContaining('before=2')])
    expect(within(thread).queryByRole('button', { name: 'Show older messages' })).toBeNull()

    await userEvent.click(within(thread).getByRole('button', { name: 'Chat with our staff' }))
    expect(await screen.findByTestId('live-chat-panel')).toBeInTheDocument()
  })

  it('has words for no chats, for a last message that is a card, and for someone else’s chat', async () => {
    server({ customer: customerFixture(), chats: [] })
    const empty = renderRoutes(storefrontRoutes, '/account/chats')
    expect(await screen.findByText('You have not chatted with us yet.')).toBeInTheDocument()
    empty.unmount()

    server({ customer: customerFixture(), chats: [chatRow({ preview: null, last_card: 'image', last_role: 'shopper', status: 'closed' })] })
    const list = renderRoutes(storefrontRoutes, '/account/chats')
    expect(await screen.findByRole('link', { name: /You: Picture/ })).toHaveTextContent('Closed')
    list.unmount()

    server({ customer: customerFixture() })
    renderRoutes(storefrontRoutes, '/account/chats/other')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('is not in the menu while the store has no live chat', async () => {
    server({ customer: customerFixture(), liveChat: { enabled: false } })
    renderRoutes(storefrontRoutes, '/account')
    const nav = await screen.findByRole('navigation', { name: 'Account' })
    expect(within(nav).getByRole('link', { name: 'Orders' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Chats/ })).toBeNull()
  })

  it('is in Bangla on a Bangla page', async () => {
    server({ customer: customerFixture(), bootstrap: bilingualBootstrap({ default_locale: 'bn' }) })
    renderRoutes(storefrontRoutes, '/account/chats')
    expect(await screen.findByRole('heading', { name: bn['livechat.account.title'] })).toBeInTheDocument()
    expect(await screen.findByText(bn['livechat.account.open'])).toBeInTheDocument()
  })
})

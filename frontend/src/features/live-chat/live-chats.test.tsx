import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { LIST_EVERY, THREAD_EVERY, WAITING_EVERY, type ChatOrderChoice, type ChatProductChoice, type LiveChatMessage, type LiveChatRow, type LiveChatSettings, type QuickReply } from '@/features/live-chat/api'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

vi.mock('@/lib/shrink-picture', () => ({
  PICTURE_TYPES: 'image/jpeg',
  // The browser's canvas is not here: a file that is not a picture cannot be read.
  shrinkPicture: async (file: File) => (file.type.startsWith('image/') ? new File(['small'], 'picture.jpg', { type: 'image/jpeg' }) : null),
}))

/** LC1a: the staff inbox of the store's live chat, against a small server that keeps the chats. */

const row = (overrides: Partial<LiveChatRow> = {}): LiveChatRow => ({
  id: 'ch-1',
  name: 'Rina Akter',
  phone: '01712345678',
  language: 'en',
  status: 'open',
  signed_in: false,
  customer: null,
  assignee: null,
  unread: true,
  preview: 'Do you have size 6?',
  last_role: 'shopper',
  last_position: 1,
  started_at: '2026-12-27T09:00:00Z',
  last_message_at: '2026-12-27T09:00:00Z',
  closed_at: null,
  ...overrides,
})
const message = (position: number, role: LiveChatMessage['role'], text: string): LiveChatMessage => ({ id: `m-${position}`, position, role, text, author: role === 'staff' ? 'Karim' : null, created_at: '2026-12-27T09:00:00Z' })

const shirt: ChatProductChoice = { id: 'p-1', slug: 'shirt', name: 'Blue shirt', image_url: null, price: '450.00', price_max: null, regular_price: '500.00', currency: 'BDT', in_stock: false }
const order: ChatOrderChoice = { id: 'o-1', number: 'W-1001', status: 'shipped', status_label: 'Shipped', fulfilment: 'delivery', placed_at: '2026-12-20T09:00:00Z', total: '510.00', currency: 'BDT', items: ['Blue shirt'] }

function server({ permissions = ['live_chat.answer', 'customers.view'], chat = row(), enabled = true, hasOlder = false, settings = {} as Partial<LiveChatSettings>, quick = [] as QuickReply[] } = {}) {
  const me = makeCurrentUser({ permissions })
  const state = {
    chat,
    messages: [message(hasOlder ? 5 : 1, 'shopper', 'Do you have size 6?')],
    waiting: 2,
    lists: [] as string[],
    asked: [] as string[],
    posts: [] as { path: string; body: Record<string, unknown> }[],
    settings: { enabled, greeting: null, greeting_bn: null, hours: null, away_message: null, away_message_bn: null, quick_replies: [], ...settings } as LiveChatSettings,
    quick,
    refuse: [] as ReturnType<typeof ok>[],
  }
  const post = (path: string, act: (body: Record<string, unknown>) => unknown) => ({
    [`POST /live-chats/ch-1/${path}`]: (init: RequestInit) => {
      const body = (init.body instanceof FormData ? Object.fromEntries(init.body) : init.body ? JSON.parse(String(init.body)) : {}) as Record<string, unknown>
      state.posts.push({ path, body })
      return state.refuse.shift() ?? ok(act(body))
    },
  })
  const change = (next: Partial<LiveChatRow>) => (state.chat = { ...state.chat, ...next })
  mockApi({
    'GET /auth/me': ok(me),
    'GET /live-chats': (_, url) => {
      state.lists.push(url.search)
      const shown = url.searchParams.get('status') === state.chat.status && !url.searchParams.get('search')
      return ok(shown ? [state.chat] : [], { pagination: { current_page: 1, per_page: 25, total: shown ? 1 : 0, last_page: 1 } })
    },
    'GET /live-chats/waiting': () => ok({ count: state.waiting }),
    'GET /live-chats/staff': ok([{ id: 'u-9', name: 'Karim' }]),
    'GET /live-chats/ch-1': (_, url) => {
      state.asked.push(url.search)
      if (url.searchParams.has('before')) return ok({ ...state.chat, messages: [message(4, 'staff', 'Older answer')], has_older: false })
      return ok({ ...state.chat, messages: state.messages.filter((m) => m.position > Number(url.searchParams.get('after') ?? 0)), has_older: hasOlder })
    },
    'GET /live-chats/quick-replies': () => ok(state.quick),
    'GET /live-chats/products': (_, url) => {
      state.asked.push(`products${url.search}`)
      return ok((url.searchParams.get('search') ?? '') === 'rice' ? [] : [shirt])
    },
    'GET /live-chats/ch-1/orders': ok([order]),
    'GET /live-chats/gone': fail(404, 'NOT_FOUND', 'Not found.'),
    ...post('messages', (body) => {
      const card: LiveChatMessage['card'] = body.product_id ? { type: 'product', product: shirt } : body.order_id ? { type: 'order', order: { ...order, own: true } } : body.image ? { type: 'image', image: { url: '/pic.jpg', width: 40, height: 30 } } : null
      const sent = { ...message(state.messages.at(-1)!.position + 1, 'staff', String(body.message)), card, author: me.user.name }
      state.messages.push(sent)
      change({ status: 'open', assignee: state.chat.assignee ?? { id: me.user.id, name: me.user.name }, unread: false })
      return sent
    }),
    ...post('read', () => change({ unread: false })),
    ...post('assign', (body) => change({ assignee: body.user_id ? { id: String(body.user_id), name: 'Karim' } : null })),
    ...post('close', () => change({ status: 'closed', unread: false })),
    ...post('reopen', () => change({ status: 'open' })),
    'GET /storefront/live-chat/settings': () => ok(state.settings),
    'PATCH /storefront/live-chat/settings': (init) => {
      const body = JSON.parse(String(init.body)) as typeof state.settings
      state.posts.push({ path: 'settings', body })
      return state.refuse.shift() ?? ok((state.settings = body))
    },
  })
  return { state, change, me }
}

const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const messages = () => within(screen.getByRole('region', { name: 'Messages' }))

let user: ReturnType<typeof userEvent.setup>
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
})
afterEach(() => {
  vi.useRealTimers()
  resetAdminLocale()
})

describe('the live chat inbox (LC1a)', () => {
  it('lists chats, filters them and searches them', async () => {
    const { state } = server()
    renderRoutes(routes, '/live-chats')
    const list = await screen.findByRole('region', { name: 'Chats' })
    const link = await within(list).findByRole('link', { name: /Rina Akter/ })
    expect(link).toHaveTextContent('New message.')
    expect(link).toHaveTextContent('Do you have size 6?')
    expect(link).toHaveTextContent('Nobody yet')
    expect(link).toHaveAttribute('href', '/live-chats/ch-1')
    expect(screen.getByText('Choose a chat from the list.')).toBeInTheDocument()

    await user.click(within(list).getByRole('combobox', { name: 'Status' }))
    await user.click(await screen.findByRole('option', { name: 'Closed' }))
    expect(await within(list).findByText('No chats here')).toBeInTheDocument()
    await user.click(within(list).getByRole('combobox', { name: 'Who has it' }))
    await user.click(await screen.findByRole('option', { name: 'Mine' }))
    await waitFor(() => expect(state.lists.at(-1)).toContain('assigned=mine'))
    await user.type(within(list).getByRole('searchbox'), '0199')
    expect(await within(list).findByText('No chat with this name or number')).toBeInTheDocument()
    await waitFor(() => expect(state.lists.at(-1)).toContain('search=0199'))
  })

  it('shows how many wait in the menu, only to who may answer', async () => {
    const { state } = server()
    const first = renderRoutes(routes, '/live-chats')
    const badge = await screen.findByTestId('live-chats-waiting')
    expect(badge.closest('a')).toHaveAttribute('href', '/live-chats')
    expect(badge).toHaveTextContent('2 chats wait for an answer')
    state.waiting = 0
    await tick(WAITING_EVERY + 100)
    await waitFor(() => expect(screen.queryByTestId('live-chats-waiting')).toBeNull())
    first.unmount()

    server({ permissions: ['products.view'] })
    renderRoutes(routes, '/live-chats')
    await screen.findByRole('navigation', { name: /./ })
    expect(screen.queryByRole('link', { name: /Live chats/ })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Chats' })).toBeNull()
  })

  it('reads a chat, answers it and shows what comes in', async () => {
    const { state, me } = server()
    renderRoutes(routes, '/live-chats/ch-1')
    expect(await screen.findByRole('heading', { name: 'Rina Akter' })).toBeInTheDocument()
    // On screen = read, once.
    await waitFor(() => expect(state.posts).toEqual([{ path: 'read', body: { position: 1 } }]))

    const box = screen.getByRole('textbox', { name: 'Your answer' })
    await user.type(box, 'Yes,{Shift>}{Enter}{/Shift}in blue.{Enter}')
    await waitFor(() => expect(messages().getAllByRole('listitem')).toHaveLength(2))
    expect(state.posts.at(-1)!.body).toMatchObject({ message: 'Yes,\nin blue.' })
    expect(box).toHaveValue('')
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Who answers this chat' })).toHaveTextContent(`${me.user.name} (me)`))

    state.messages.push(message(3, 'shopper', 'Great, thanks'))
    state.chat = { ...state.chat, unread: true }
    await tick(THREAD_EVERY + 100)
    expect(await messages().findByText('Great, thanks')).toBeInTheDocument()
    expect(messages().getAllByRole('listitem')).toHaveLength(3)
    expect(state.asked.at(-1)).toContain('after=')
    await waitFor(() => expect(state.posts.at(-1)).toEqual({ path: 'read', body: { position: 3 } }))
  })

  it('keeps an answer that could not be sent, and its number when sent again', async () => {
    const { state } = server({ chat: row({ unread: false }) })
    renderRoutes(routes, '/live-chats/ch-1')
    const box = await screen.findByRole('textbox', { name: 'Your answer' })
    state.refuse.push(fail(500, 'SERVER_ERROR', 'Server error'))
    await user.type(box, 'Yes{Enter}')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(box).toHaveValue('Yes')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(box).toHaveValue(''))
    const [first, second] = state.posts.filter((p) => p.path === 'messages')
    expect(first!.body.client_id).toBe(second!.body.client_id)
  })

  it('gives a chat to a colleague, closes it and opens it again', async () => {
    const { state } = server({ chat: row({ unread: false, customer: { id: 'c-1', name: 'Rina A.', code: 'C-1' } }) })
    renderRoutes(routes, '/live-chats/ch-1')
    // Found by the number only: said so.
    expect(await screen.findByRole('link', { name: 'Rina A.' })).toHaveAttribute('href', '/customers/c-1')
    expect(screen.getByText('(by phone number, not verified)')).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Who answers this chat' }))
    await user.click(await screen.findByRole('option', { name: 'Karim' }))
    await waitFor(() => expect(state.posts.at(-1)).toEqual({ path: 'assign', body: { user_id: 'u-9' } }))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Who answers this chat' })).toHaveTextContent('Karim'))

    await user.click(screen.getByRole('button', { name: 'Close chat' }))
    await user.click(await screen.findByRole('button', { name: 'Open again' }))
    expect(await screen.findByRole('button', { name: 'Close chat' })).toBeInTheDocument()
    expect(state.posts.map((p) => p.path)).toEqual(['assign', 'close', 'reopen'])
  })

  it('shows older messages, and a chat that is not there', async () => {
    const { state } = server({ chat: row({ unread: false }), hasOlder: true })
    const first = renderRoutes(routes, '/live-chats/ch-1')
    await user.click(await screen.findByRole('button', { name: 'Show older messages' }))
    expect(await messages().findByText('Older answer')).toBeInTheDocument()
    expect(state.asked.some((q) => q.includes('before=5'))).toBe(true)
    expect(messages().getAllByRole('listitem')[0]).toHaveTextContent('Older answer')
    // Still gone after the next look.
    await tick(THREAD_EVERY + 100)
    expect(screen.queryByRole('button', { name: 'Show older messages' })).toBeNull()
    first.unmount()

    server()
    renderRoutes(routes, '/live-chats/gone')
    expect(await screen.findByRole('button', { name: /Try again|Retry/ })).toBeInTheDocument()
  })

  it('asks for the list again by itself', async () => {
    const { state } = server()
    renderRoutes(routes, '/live-chats')
    await screen.findByRole('link', { name: /Rina Akter/ })
    const before = state.lists.length
    await tick(LIST_EVERY + 100)
    expect(state.lists.length).toBeGreaterThan(before)
  })
})

describe('live chat settings (LC1a)', () => {
  it('switches live chat on with its first words', async () => {
    const { state } = server({ permissions: ['storefront.manage', 'live_chat.answer'], enabled: false })
    renderRoutes(routes, '/live-chats')
    await user.click(await screen.findByRole('link', { name: 'Switch it on' }))
    const box = await screen.findByRole('switch', { name: 'Live chat is on' })
    expect(box).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await user.click(box)
    await user.type(screen.getByRole('textbox', { name: 'First words (English)' }), ' Welcome! ')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(state.settings).toEqual({ enabled: true, greeting: 'Welcome!', greeting_bn: null, hours: null, away_message: null, away_message_bn: null, quick_replies: [] }))
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'Live chats' }))
    await screen.findByRole('region', { name: 'Chats' })
    expect(screen.queryByText('Live chat is off: the store shows no chat button.')).toBeNull()
  })

  it('shows a refusal at its field', async () => {
    const { state } = server({ permissions: ['storefront.manage'] })
    renderRoutes(routes, '/live-chats/settings')
    const field = await screen.findByRole('textbox', { name: 'First words (Bangla)' })
    state.refuse.push(fail(422, 'VALIDATION_FAILED', 'Invalid', { greeting_bn: ['Too long.'] }))
    await user.type(field, 'ক')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(field).toHaveAccessibleDescription('Too long.'))
  })
})

describe('what goes with an answer (LC1b)', () => {
  const replies: QuickReply[] = [
    { shortcut: 'hours', text: 'We are open 9 to 9.', text_bn: 'আমরা ৯টা থেকে ৯টা খোলা।' },
    { shortcut: 'delivery', text: 'Delivery takes 2 days.', text_bn: null },
  ]
  const sent = (state: ReturnType<typeof server>['state']) => state.posts.filter((p) => p.path === 'messages').map((p) => p.body)

  it('puts a quick reply in the box after “/”, by keyboard, without sending it', async () => {
    const { state } = server({ chat: row({ unread: false }), quick: replies })
    renderRoutes(routes, '/live-chats/ch-1')
    const box = await screen.findByRole('textbox', { name: 'Your answer' })
    await user.type(box, '/')
    const list = await screen.findByRole('listbox', { name: 'Quick replies' })
    expect(within(list).getAllByRole('option')).toHaveLength(2)
    await user.keyboard('{ArrowDown}')
    expect(box).toHaveAttribute('aria-activedescendant', within(list).getByRole('option', { name: /delivery/ }).id)
    await user.keyboard('{Enter}')
    expect(box).toHaveValue('Delivery takes 2 days.')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(sent(state)).toHaveLength(0)

    await user.clear(box)
    await user.type(box, '/hou')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    // Nothing fits: "/xyz" is sent as it is.
    await user.clear(box)
    await user.type(box, '/xyz{Enter}')
    await waitFor(() => expect(sent(state)).toHaveLength(1))
    expect(sent(state)[0]!.message).toBe('/xyz')
  })

  it('opens the quick replies by the button too, keeps what is written, and answers a Bangla shopper in Bangla', async () => {
    server({ chat: row({ unread: false, language: 'bn' }), quick: replies })
    renderRoutes(routes, '/live-chats/ch-1')
    const box = await screen.findByRole('textbox', { name: 'Your answer' })
    await user.type(box, 'Hello!')
    await user.click(screen.getByRole('button', { name: 'Quick replies' }))
    await user.click(await screen.findByRole('option', { name: /hours/ }))
    expect(box).toHaveValue('Hello! আমরা ৯টা থেকে ৯টা খোলা।')
    expect(box).toHaveFocus()
  })

  it('says where quick replies are made while there are none', async () => {
    server({ chat: row({ unread: false }), permissions: ['live_chat.answer', 'storefront.manage'] })
    renderRoutes(routes, '/live-chats/ch-1')
    await screen.findByRole('textbox', { name: 'Your answer' })
    await user.click(screen.getByRole('button', { name: 'Quick replies' }))
    expect(await screen.findByText(/There are no quick replies yet/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Add some' })).toHaveAttribute('href', '/live-chats/settings')
  })

  it('sends a product', async () => {
    const { state } = server({ chat: row({ unread: false }) })
    renderRoutes(routes, '/live-chats/ch-1')
    await user.click(await screen.findByRole('button', { name: 'Product' }))
    await user.type(await screen.findByRole('combobox', { name: 'Search the store’s products' }), 'rice')
    expect(await screen.findByText('No product on sale in the store fits.')).toBeInTheDocument()
    await user.clear(screen.getByRole('combobox', { name: 'Search the store’s products' }))
    await user.click(await screen.findByRole('option', { name: /Blue shirt/ }))
    expect(screen.getByTestId('reply-attachment')).toHaveTextContent('Blue shirt')
    expect(sent(state)).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(screen.queryByTestId('reply-attachment')).toBeNull())
    expect(sent(state)[0]).toMatchObject({ message: '', product_id: 'p-1' })
    expect(messages().getByText('Blue shirt')).toBeInTheDocument()
    expect(messages().getByText('Sold out')).toBeInTheDocument()
  })

  it('sends an order’s status, and tells that a guest’s number is not verified', async () => {
    const { state } = server({ chat: row({ unread: false }), permissions: ['live_chat.answer', 'web_orders.view'] })
    renderRoutes(routes, '/live-chats/ch-1')
    await user.click(await screen.findByRole('button', { name: 'Order status' }))
    expect(await screen.findByText(/It is not verified: the shopper sees the status/)).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: /W-1001/ }))
    // Refused: what was chosen stays.
    state.refuse.push(fail(422, 'VALIDATION_FAILED', 'Invalid', { order_id: ['This order does not belong to this chat.'] }))
    await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'On its way{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('This order does not belong to this chat.')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(messages().getByText('Order W-1001')).toBeInTheDocument())
    expect(messages().getByText('Shipped')).toBeInTheDocument()
    expect(sent(state)).toHaveLength(2)
    expect(sent(state)[1]).toMatchObject({ message: 'On its way', order_id: 'o-1', client_id: sent(state)[0]!.client_id })
  })

  it('has no orders for who may not see web orders', async () => {
    server({ chat: row({ unread: false }) })
    renderRoutes(routes, '/live-chats/ch-1')
    await screen.findByRole('button', { name: 'Product' })
    expect(screen.queryByRole('button', { name: 'Order status' })).toBeNull()
  })

  it('sends a picture, made small first, and says when a file is none', async () => {
    const { state } = server({ chat: row({ unread: false }) })
    renderRoutes(routes, '/live-chats/ch-1')
    const file = await screen.findByTestId('reply-file')
    const upload = userEvent.setup({ advanceTimers: vi.advanceTimersByTime, applyAccept: false })
    await upload.upload(file, new File(['x'], 'notes.txt', { type: 'text/plain' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This file is not a picture we can read.')
    await upload.upload(file, new File(['a big one'], 'box.png', { type: 'image/png' }))
    expect(await screen.findByRole('img', { name: 'Picture to send' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(await messages().findByRole('img', { name: 'Picture in the chat' })).toHaveAttribute('src', '/pic.jpg')
    expect(sent(state)[0]!.image).toBeInstanceOf(File)
    expect((sent(state)[0]!.image as File).name).toBe('picture.jpg')
  })

  it('names a card without words in the list', async () => {
    server({ chat: row({ unread: false, preview: null, last_card: 'image', last_role: 'staff' }) })
    renderRoutes(routes, '/live-chats')
    expect(await screen.findByRole('link', { name: /Rina Akter/ })).toHaveTextContent('Answered: Picture')
  })
})

describe('opening hours and quick replies in the settings (LC1b)', () => {
  it('saves the times of the week, the words while closed and the quick replies', async () => {
    const { state } = server({ permissions: ['storefront.manage'] })
    renderRoutes(routes, '/live-chats/settings')
    await user.click(await screen.findByRole('switch', { name: 'Staff answer only at certain times' }))
    await user.click(screen.getByRole('switch', { name: 'Friday' }))
    fireEvent.change(screen.getByLabelText('Saturday: from'), { target: { value: '18:00' } })
    fireEvent.change(screen.getByLabelText('Saturday: until'), { target: { value: '02:00' } })
    expect(screen.getByText('until the next morning')).toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: 'Words while you are closed (English)' }), 'Back at 9')

    await user.click(screen.getByRole('button', { name: 'Add a quick reply' }))
    await user.click(screen.getByRole('button', { name: 'Add a quick reply' }))
    await user.click(screen.getByRole('button', { name: 'Add a quick reply' }))
    const [first, second] = screen.getAllByRole('group', { name: /Quick reply/ })
    await user.type(within(first!).getByRole('textbox', { name: 'Short name' }), 'hours')
    await user.type(within(second!).getByRole('textbox', { name: 'Short name' }), '/Hours')
    await user.type(within(second!).getByRole('textbox', { name: 'Answer (English)' }), 'Nine to nine')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    // The blank one is gone; the others need a look.
    expect(screen.getAllByRole('group', { name: /Quick reply/ })).toHaveLength(2)
    expect(within(first!).getByRole('textbox', { name: 'Answer (English)' })).toHaveAccessibleDescription('Enter the answer.')
    expect(within(second!).getByRole('textbox', { name: 'Short name' })).toHaveAccessibleDescription('This short name is there twice.')
    expect(state.posts).toHaveLength(0)

    await user.click(within(first!).getByRole('button', { name: 'Remove quick reply 1' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    const day = ['09:00', '21:00']
    await waitFor(() => expect(state.settings).toEqual({
      enabled: true, greeting: null, greeting_bn: null, away_message: 'Back at 9', away_message_bn: null,
      hours: { sat: ['18:00', '02:00'], sun: day, mon: day, tue: day, wed: day, thu: day, fri: null },
      quick_replies: [{ shortcut: 'Hours', text: 'Nine to nine', text_bn: null }],
    }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled())
  })

  it('copies the first day’s times to the open days and wants both times', async () => {
    const day: [string, string] = ['09:00', '21:00']
    const { state } = server({ permissions: ['storefront.manage'], settings: { hours: { sat: ['10:00', '20:00'], sun: day, mon: null, tue: day, wed: day, thu: day, fri: null } } })
    renderRoutes(routes, '/live-chats/settings')
    await user.click(await screen.findByRole('button', { name: 'Same times every open day' }))
    expect(screen.getByLabelText('Thursday: until')).toHaveValue('20:00')
    expect(screen.queryByLabelText('Monday: from')).toBeNull()
    fireEvent.change(screen.getByLabelText('Sunday: from'), { target: { value: '' } })
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByLabelText('Sunday: from')).toHaveAccessibleDescription('Enter both times.')
    expect(state.posts).toHaveLength(0)
  })

  it('asks before unsaved settings are left', async () => {
    server({ permissions: ['storefront.manage', 'live_chat.answer'] })
    renderRoutes(routes, '/live-chats/settings')
    await user.click(await screen.findByRole('button', { name: 'Add a quick reply' }))
    await user.type(screen.getByRole('textbox', { name: 'Short name' }), 'a')
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'Live chats' }))
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
  })
})

describe('live chat in Bangla (LC1a)', () => {
  beforeEach(() => setAdminLocale('bn'))

  it('has no English left in the inbox, a chat and the settings', async () => {
    const day: [string, string] = ['09:00', '02:00']
    const { state } = server({
      permissions: ['live_chat.answer', 'customers.view', 'storefront.manage', 'web_orders.view'],
      enabled: false,
      chat: row({ name: 'রিনা', preview: 'সাইজ ৬ আছে?' }),
      settings: { hours: { sat: day, sun: day, mon: day, tue: day, wed: day, thu: day, fri: null }, quick_replies: [{ shortcut: 'সময়', text: 'আমরা খোলা', text_bn: null }] },
    })
    state.messages = [
      { ...message(1, 'shopper', 'সাইজ ৬ আছে?'), card: { type: 'product', product: null } },
      { ...message(2, 'staff', ''), author: 'করিম', card: { type: 'order', order: { ...order, number: '১', own: true } } },
    ]
    const inbox = renderRoutes(routes, '/live-chats/ch-1')
    expect(await screen.findByRole('heading', { name: bn['nav.liveChats'] })).toBeInTheDocument()
    await screen.findByRole('textbox', { name: bn['liveChats.reply'] })
    await screen.findByText(bn['liveChats.off'])
    expect(await screen.findByText('অর্ডার ১', { exact: false })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: bn['liveChats.order'] }))
    await screen.findByText(/যাচাই করা নয়: কাস্টমার/)
    expect(englishLeftovers(screenText(document.body)).filter((text) => !/W-1001|Blue shirt/.test(text))).toEqual([])
    await user.keyboard('{Escape}')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
    inbox.unmount()

    renderRoutes(routes, '/live-chats/settings')
    await screen.findByRole('switch', { name: bn['liveChats.settings.enabled'] })
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })
})

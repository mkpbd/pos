import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { LIST_EVERY, THREAD_EVERY, WAITING_EVERY, type LiveChatMessage, type LiveChatRow } from '@/features/live-chat/api'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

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

function server({ permissions = ['live_chat.answer', 'customers.view'], chat = row(), enabled = true, hasOlder = false } = {}) {
  const me = makeCurrentUser({ permissions })
  const state = {
    chat,
    messages: [message(hasOlder ? 5 : 1, 'shopper', 'Do you have size 6?')],
    waiting: 2,
    lists: [] as string[],
    asked: [] as string[],
    posts: [] as { path: string; body: Record<string, unknown> }[],
    settings: { enabled, greeting: null as string | null, greeting_bn: null as string | null },
    refuse: [] as ReturnType<typeof ok>[],
  }
  const post = (path: string, act: (body: Record<string, unknown>) => unknown) => ({
    [`POST /live-chats/ch-1/${path}`]: (init: RequestInit) => {
      const body = (init.body ? JSON.parse(String(init.body)) : {}) as Record<string, unknown>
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
    'GET /live-chats/gone': fail(404, 'NOT_FOUND', 'Not found.'),
    ...post('messages', (body) => {
      const sent = { ...message(state.messages.at(-1)!.position + 1, 'staff', String(body.message)), author: me.user.name }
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
    expect(state.lists.at(-1)).toContain('search=0199')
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
    await waitFor(() => expect(state.settings).toEqual({ enabled: true, greeting: 'Welcome!', greeting_bn: null }))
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

describe('live chat in Bangla (LC1a)', () => {
  beforeEach(() => setAdminLocale('bn'))

  it('has no English left in the inbox, a chat and the settings', async () => {
    server({ permissions: ['live_chat.answer', 'customers.view', 'storefront.manage'], enabled: false, chat: row({ preview: 'সাইজ ৬ আছে?' }) })
    const inbox = renderRoutes(routes, '/live-chats/ch-1')
    expect(await screen.findByRole('heading', { name: bn['nav.liveChats'] })).toBeInTheDocument()
    await screen.findByRole('textbox', { name: bn['liveChats.reply'] })
    await screen.findByText(bn['liveChats.off'])
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
    inbox.unmount()

    renderRoutes(routes, '/live-chats/settings')
    await screen.findByRole('switch', { name: bn['liveChats.settings.enabled'] })
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })
})

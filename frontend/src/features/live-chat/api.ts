import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, toPaginated, type Paginated } from '@/lib/api/client'
import type { ChatCard, ChatOrder, ChatProduct } from '@/storefront/live-chat/api'

/* LC1a: the staff side of the online store's live chat (live_chat.answer; settings: storefront.manage). */

export type LiveChatRow = {
  id: string
  name: string
  phone: string | null
  language: 'en' | 'bn'
  status: 'open' | 'closed'
  /** The shopper is signed in; otherwise `customer` was found by the phone number they typed. */
  signed_in: boolean
  /** Null without customers.view too. */
  customer: { id: string; name: string; code: string } | null
  assignee: { id: string; name: string | null } | null
  unread: boolean
  /** Null: the last message has no words; `last_card` says what it is. */
  preview: string | null
  last_card?: ChatCard['type'] | null
  last_role: 'shopper' | 'staff' | null
  last_position: number
  started_at: string
  last_message_at: string
  closed_at: string | null
}

export type LiveChatMessage = { id: string; position: number; role: 'shopper' | 'staff'; text: string; card?: ChatCard | null; author: string | null; created_at: string }

export type LiveChatThread = LiveChatRow & { messages: LiveChatMessage[]; has_older: boolean }

export type LiveChatFilters = { status: 'open' | 'closed'; assigned: 'all' | 'mine' | 'none'; search: string; page: number }

/** LC1b */
export type QuickReply = { shortcut: string; text: string; text_bn: string | null }
export type ChatProductChoice = ChatProduct & { id: string }
export type ChatOrderChoice = Omit<ChatOrder, 'own'> & { id: string; total: string; currency: string; items: string[] }
export type ReplyInput = { message: string; client_id: string; product_id?: string; order_id?: string; image?: File }

export const WEEK = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'] as const
export type Day = (typeof WEEK)[number]
/** From and until ("09:00"), in the shop's time; until ≤ from = the next morning; null = closed. */
export type OpeningHours = Record<Day, [string, string] | null>

export type LiveChatSettings = {
  enabled: boolean
  greeting: string | null
  greeting_bn: string | null
  /** Null: always open. */
  hours: OpeningHours | null
  away_message: string | null
  away_message_bn: string | null
  quick_replies: QuickReply[]
}

export const LIVE_CHAT_PERMISSION = 'live_chat.answer'
export const MAX_MESSAGE_LENGTH = 1000

/** New messages are asked for this often: the open chat, the list beside it, the number in the menu. */
export const THREAD_EVERY = 3_000
export const LIST_EVERY = 10_000
export const WAITING_EVERY = 20_000

const BASE = '/live-chats'

export const liveChatKeys = {
  lists: ['live-chats', 'list'] as const,
  list: (filters: LiveChatFilters) => ['live-chats', 'list', filters] as const,
  thread: (id: string) => ['live-chats', 'thread', id] as const,
  waiting: ['live-chats', 'waiting'] as const,
  staff: ['live-chats', 'staff'] as const,
  settings: ['live-chats', 'settings'] as const,
  quickReplies: ['live-chats', 'quick-replies'] as const,
  products: (search: string) => ['live-chats', 'products', search] as const,
  orders: (id: string) => ['live-chats', 'orders', id] as const,
}

export function useLiveChatsQuery(filters: LiveChatFilters) {
  return useQuery({
    queryKey: liveChatKeys.list(filters),
    queryFn: ({ signal }): Promise<Paginated<LiveChatRow>> =>
      api
        .get<LiveChatRow[]>(BASE, {
          signal,
          query: { status: filters.status, assigned: filters.assigned === 'all' ? undefined : filters.assigned, search: filters.search || undefined, page: filters.page },
        })
        .then(toPaginated),
    placeholderData: keepPreviousData,
    refetchInterval: LIST_EVERY,
  })
}

/** Open chats with something new that are this person's or nobody's. */
export function useWaitingChatsQuery(enabled: boolean) {
  return useQuery({
    queryKey: liveChatKeys.waiting,
    queryFn: ({ signal }) => api.get<{ count: number }>(`${BASE}/waiting`, { signal }).then((r) => r.data.count),
    refetchInterval: WAITING_EVERY,
    enabled,
  })
}

export function useChatStaffQuery() {
  return useQuery({
    queryKey: liveChatKeys.staff,
    queryFn: ({ signal }) => api.get<{ id: string; name: string }[]>(`${BASE}/staff`, { signal }).then((r) => r.data),
    staleTime: 5 * 60_000,
  })
}

export function useQuickRepliesQuery() {
  return useQuery({
    queryKey: liveChatKeys.quickReplies,
    queryFn: ({ signal }) => api.get<QuickReply[]>(`${BASE}/quick-replies`, { signal }).then((r) => r.data),
    staleTime: 5 * 60_000,
  })
}

/** Products on sale in the store. */
export function useChatProductsQuery(search: string) {
  return useQuery({
    queryKey: liveChatKeys.products(search),
    queryFn: ({ signal }): Promise<ChatProductChoice[]> => api.get<ChatProductChoice[]>(`${BASE}/products`, { signal, query: { search: search || undefined } }).then((r) => r.data),
    placeholderData: keepPreviousData,
  })
}

/** The orders of the person in this chat (web_orders.view too). */
export function useChatOrdersQuery(id: string) {
  return useQuery({
    queryKey: liveChatKeys.orders(id),
    queryFn: ({ signal }) => api.get<ChatOrderChoice[]>(`${BASE}/${id}/orders`, { signal }).then((r) => r.data),
  })
}

export function mergeMessages(now: LiveChatMessage[], more: LiveChatMessage[]): LiveChatMessage[] {
  const known = new Set(now.map((message) => message.position))
  const fresh = more.filter((message) => !known.has(message.position))
  return fresh.length === 0 ? now : [...now, ...fresh].sort((a, b) => a.position - b.position)
}

/** One chat. After the first time only what is new is asked for and added to what is there. */
export function useLiveChatQuery(id: string) {
  const client = useQueryClient()
  const key = liveChatKeys.thread(id)
  return useQuery({
    queryKey: key,
    queryFn: async ({ signal }): Promise<LiveChatThread> => {
      const after = client.getQueryData<LiveChatThread>(key)?.messages.at(-1)?.position
      const { data } = await api.get<LiveChatThread>(`${BASE}/${id}`, { signal, query: { after } })
      // Read again: an answer sent meanwhile, or older messages, may have been added.
      const now = client.getQueryData<LiveChatThread>(key)
      return now && after !== undefined ? { ...data, messages: mergeMessages(now.messages, data.messages), has_older: now.has_older } : data
    },
    refetchInterval: THREAD_EVERY,
  })
}

export function useOlderMessagesMutation(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (before: number) => api.get<LiveChatThread>(`${BASE}/${id}`, { query: { before } }).then((r) => r.data),
    onSuccess: (older) =>
      client.setQueryData<LiveChatThread>(liveChatKeys.thread(id), (now) => now && { ...now, messages: mergeMessages(now.messages, older.messages), has_older: older.has_older }),
  })
}

const refreshLists = (client: QueryClient) => {
  void client.invalidateQueries({ queryKey: liveChatKeys.lists })
  void client.invalidateQueries({ queryKey: liveChatKeys.waiting })
}

export function useReplyMutation(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ image, ...input }: ReplyInput) => {
      let body: typeof input | FormData = input
      if (image) {
        body = new FormData()
        for (const [key, value] of Object.entries(input)) body.append(key, value)
        body.append('image', image)
      }
      return api.post<LiveChatMessage>(`${BASE}/${id}/messages`, body).then((r) => r.data)
    },
    onSuccess: (message) => {
      client.setQueryData<LiveChatThread>(liveChatKeys.thread(id), (now) => now && { ...now, status: 'open', messages: mergeMessages(now.messages, [message]) })
      void client.invalidateQueries({ queryKey: liveChatKeys.thread(id) })
      refreshLists(client)
    },
  })
}

export type ChatAction = { action: 'read'; position: number } | { action: 'assign'; user_id: string | null } | { action: 'close' } | { action: 'reopen' }

export function useChatActionMutation(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ action, ...body }: ChatAction) => api.post<LiveChatRow>(`${BASE}/${id}/${action}`, body).then((r) => r.data),
    onSuccess: (row) => {
      client.setQueryData<LiveChatThread>(liveChatKeys.thread(id), (now) => now && { ...now, ...row })
      refreshLists(client)
    },
  })
}

export function useLiveChatSettingsQuery(enabled = true) {
  return useQuery({
    queryKey: liveChatKeys.settings,
    queryFn: ({ signal }) => api.get<LiveChatSettings>('/storefront/live-chat/settings', { signal }).then((r) => r.data),
    enabled,
  })
}

export function useSaveLiveChatSettingsMutation() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: LiveChatSettings) => api.patch<LiveChatSettings>('/storefront/live-chat/settings', input).then((r) => r.data),
    onSuccess: (settings) => {
      client.setQueryData(liveChatKeys.settings, settings)
      client.setQueryData(liveChatKeys.quickReplies, settings.quick_replies)
    },
  })
}

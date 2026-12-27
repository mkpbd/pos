import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { storeApi } from '../http'
import { useLocale } from '../i18n/locale'
import type { Locale } from '../i18n/runtime'
import { toPage, type Page } from '../orders/account-api'
import { accountKeys, localized } from '../store-keys'

/*
 * LC1a live chat endpoints (store host). The browser's token goes in a header, so it is in no access log.
 */

export const MAX_MESSAGE_LENGTH = 1000

/** LC1b: what a message shows besides its words, as it is now; null `product` / `order`: no longer there. */
export type ChatCard =
  | { type: 'product'; product: ChatProduct | null }
  | { type: 'order'; order: ChatOrder | null }
  | { type: 'image'; image: { url: string; width: number; height: number } }

export type ChatProduct = {
  slug: string
  name: string
  image_url: string | null
  price: string
  price_max: string | null
  regular_price: string | null
  currency: string
  in_stock: boolean
}

/** `own`: of the shopper's account; otherwise `number` is only its end. */
export type ChatOrder = { number: string; status: string; status_label: string; fulfilment: string; placed_at: string; own: boolean }

export type LiveChatMessage = { id: string; position: number; role: 'shopper' | 'staff'; text: string; card?: ChatCard | null; created_at: string }

/** By the shop's opening hours; `opens_at`: the next opening while closed. */
export type Opening = { open: boolean; opens_at: string | null }

export type LiveChatState = Partial<Opening> & {
  /** Null: no chat with this token, or it is someone else's. */
  chat: { status: 'open' | 'closed'; name: string } | null
  /** Oldest first; only those after the asked position. */
  messages: LiveChatMessage[]
}

export type SendInput = { message: string; client_id: string; language: Locale; after: number; name?: string; phone?: string }

const headers = (token: string | null): Record<string, string> => (token ? { 'X-Chat-Token': token } : {})

export async function fetchLiveChat(token: string | null, after: number, signal?: AbortSignal): Promise<LiveChatState> {
  return (await storeApi.get<LiveChatState>('/store/live-chat', { signal, headers: headers(token), query: { after } })).data
}

export async function sendLiveChat(token: string, input: SendInput, image?: File): Promise<LiveChatState> {
  let body: SendInput | FormData = input
  if (image) {
    body = new FormData()
    for (const [key, value] of Object.entries(input)) if (value !== undefined) body.append(key, String(value))
    body.append('image', image)
  }
  return (await storeApi.post<LiveChatState>('/store/live-chat/messages', body, { headers: headers(token) })).data
}

/* LC1b: the signed-in shopper's chats (My account). */

export type AccountChat = { id: string; status: 'open' | 'closed'; started_at: string; last_message_at: string }
export type AccountChatRow = AccountChat & { preview: string | null; last_role: 'shopper' | 'staff'; last_card: ChatCard['type'] | null }
export type AccountChatThread = AccountChat & { messages: LiveChatMessage[]; has_older: boolean }

export function useAccountChatsQuery(page: number) {
  const { locale } = useLocale()
  return useQuery({
    queryKey: localized(accountKeys.chatList(page), locale),
    queryFn: ({ signal }): Promise<Page<AccountChatRow>> => storeApi.get<AccountChatRow[]>('/store/account/live-chats', { signal, query: { page: page > 1 ? page : undefined } }).then(toPage),
    placeholderData: keepPreviousData,
  })
}

/** One chat; each further page holds the messages before. Another shopper's chat is a 404. */
export function useAccountChatQuery(id: string) {
  const { locale } = useLocale()
  return useInfiniteQuery({
    queryKey: localized(accountKeys.chat(id), locale),
    queryFn: ({ signal, pageParam }) => storeApi.get<AccountChatThread>(`/store/account/live-chats/${encodeURIComponent(id)}`, { signal, query: { before: pageParam } }).then((r) => r.data),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (older) => (older.has_older ? older.messages[0]?.position : undefined),
  })
}

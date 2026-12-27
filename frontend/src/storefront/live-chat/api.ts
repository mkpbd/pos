import { storeApi } from '../http'
import type { Locale } from '../i18n/runtime'

/*
 * LC1a live chat endpoints (store host). The browser's token goes in a header, so it is in no access log.
 */

export const MAX_MESSAGE_LENGTH = 1000

export type LiveChatMessage = { id: string; position: number; role: 'shopper' | 'staff'; text: string; created_at: string }

export type LiveChatState = {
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

export async function sendLiveChat(token: string, input: SendInput): Promise<LiveChatState> {
  return (await storeApi.post<LiveChatState>('/store/live-chat/messages', input, { headers: headers(token) })).data
}

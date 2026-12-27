import { randomHex } from '@/lib/random-id'

/*
 * LC1a: what the browser keeps of a live chat: its random token (the server stores only a hash) and how far
 * the shopper has read. Storage can be blocked: every access is guarded, and without it the chat lasts as
 * long as the page.
 */

export const LIVE_CHAT_TOKEN_KEY = 'sf-live-chat'
export const LIVE_CHAT_SEEN_KEY = 'sf-live-chat-seen'

const TOKEN = /^[A-Za-z0-9_-]{32,100}$/

export const newChatToken = () => randomHex(32)

export function readChatToken(): string | null {
  try {
    const value = window.localStorage.getItem(LIVE_CHAT_TOKEN_KEY)
    return value && TOKEN.test(value) ? value : null
  } catch {
    return null
  }
}

export function writeChatToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(LIVE_CHAT_TOKEN_KEY, token)
    else {
      window.localStorage.removeItem(LIVE_CHAT_TOKEN_KEY)
      window.localStorage.removeItem(LIVE_CHAT_SEEN_KEY)
    }
  } catch {
    // Storage blocked or full: the chat is not remembered after a reload.
  }
}

export function readSeen(): number {
  try {
    const value = Number(window.localStorage.getItem(LIVE_CHAT_SEEN_KEY))
    return Number.isInteger(value) && value > 0 ? value : 0
  } catch {
    return 0
  }
}

export function writeSeen(position: number): void {
  try {
    window.localStorage.setItem(LIVE_CHAT_SEEN_KEY, String(position))
  } catch {
    // As above.
  }
}

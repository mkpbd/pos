import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '@/lib/api/client'
import { randomId } from '@/lib/random-id'
import { useLocale } from '../i18n/locale'
import { fetchLiveChat, sendLiveChat, type LiveChatMessage, type LiveChatState, type Opening } from './api'
import { newChatToken, readChatToken, readSeen, writeChatToken, writeSeen } from './chat-store'

/** How often new messages are asked for: with the chat open, and with it closed (the number on the button). */
export const OPEN_EVERY = 3_000
export const CLOSED_EVERY = 20_000

export type Outgoing = { clientId: string; text: string; image?: File; state: 'sending' | 'failed'; reason?: 'busy' | 'off' | 'picture' | 'failed' }
export type Guest = { name: string; phone: string }
/** `ok`: on its way or sent. `guest`: the server wants a name and a number first (`errors` by field). */
export type SendResult = { kind: 'ok' } | { kind: 'failed' } | { kind: 'guest'; errors: Record<string, string> }

export type LiveChat = {
  chat: LiveChatState['chat']
  messages: LiveChatMessage[]
  outgoing: Outgoing[]
  /** The chat this browser had is being fetched. */
  loading: boolean
  unread: number
  /** The shop's opening hours, as the server said last; null: not asked yet. */
  opening: Opening | null
  send: (text: string, guest?: Guest, image?: File) => Promise<SendResult>
  retry: (clientId: string) => Promise<SendResult>
  /** A message that could not be sent is given up. */
  discard: (clientId: string) => void
}

const byPosition = (now: LiveChatMessage[], more: LiveChatMessage[]) => {
  const known = new Set(now.map((message) => message.position))
  const fresh = more.filter((message) => !known.has(message.position))
  return fresh.length === 0 ? now : [...now, ...fresh].sort((a, b) => a.position - b.position)
}

/** An older server says nothing: open. */
const openingOf = (state: Partial<Opening>): Opening => ({ open: state.open ?? true, opens_at: state.opens_at ?? null })

/**
 * LC1a: the shopper's live chat. New messages are asked for while the chat is open (every 3 seconds) and,
 * once there is a chat, also while it is closed (every 20), never in a hidden tab.
 */
export function useLiveChat(open: boolean): LiveChat {
  const { locale } = useLocale()
  const [chat, setChat] = useState<LiveChatState['chat']>(null)
  const [messages, setMessages] = useState<LiveChatMessage[]>([])
  const [outgoing, setOutgoing] = useState<Outgoing[]>([])
  const [opening, setOpening] = useState<Opening | null>(null)
  const [seen, setSeen] = useState(readSeen)
  const [fetched, setFetched] = useState(false)
  /** This browser had a chat when the page opened. */
  const [remembered, setRemembered] = useState(() => readChatToken() !== null)
  const token = useRef(readChatToken())
  const last = useRef(0)
  // Counted up by each send and when the chat is dropped: what was asked before says nothing about the chat now.
  const era = useRef(0)

  const take = useCallback((state: LiveChatState) => {
    setChat(state.chat)
    setMessages((now) => byPosition(now, state.messages))
    last.current = Math.max(last.current, ...state.messages.map((message) => message.position))
  }, [])

  const drop = useCallback(() => {
    era.current += 1
    token.current = null
    last.current = 0
    writeChatToken(null)
    setChat(null)
    setMessages([])
    setSeen(0)
    setRemembered(false)
  }, [])

  // A signed-in shopper's chat of another device has no token here: it is asked for when the chat is opened.
  const active = open || chat !== null || remembered || outgoing.length > 0
  const started = chat !== null
  useEffect(() => {
    if (!active) return
    let timer: number | undefined
    const controller = new AbortController()
    const again = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(ask, open ? OPEN_EVERY : CLOSED_EVERY)
    }
    const ask = async () => {
      if (document.visibilityState === 'hidden') return again()
      const asked = era.current
      try {
        const state = await fetchLiveChat(token.current, last.current, controller.signal)
        if (controller.signal.aborted) return
        if (asked === era.current) {
          setFetched(true)
          setOpening(openingOf(state))
          if (!state.chat) {
            // The chat is gone, or someone else's. Nothing to wait for before the next first message.
            if (token.current) drop()
            return
          }
          take(state)
        }
      } catch {
        if (controller.signal.aborted) return
        setFetched(true)
      }
      again()
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') void ask()
    }
    document.addEventListener('visibilitychange', onVisible)
    void ask()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [active, open, started, take, drop])

  const newest = messages.at(-1)?.position ?? 0
  if (open && newest > seen) setSeen(newest)
  useEffect(() => {
    if (seen > 0) writeSeen(seen)
  }, [seen])

  const guestOf = useRef<Guest | undefined>(undefined)
  const discard = useCallback((clientId: string) => setOutgoing((now) => now.filter((o) => o.clientId !== clientId)), [])
  const post = useCallback(async ({ clientId, text, image }: Pick<Outgoing, 'clientId' | 'text' | 'image'>, guest?: Guest): Promise<SendResult> => {
    guestOf.current = guest ?? guestOf.current
    era.current += 1
    setOutgoing((now) => [...now.filter((o) => o.clientId !== clientId), { clientId, text, image, state: 'sending' }])
    token.current ??= newChatToken()
    writeChatToken(token.current)
    try {
      const state = await sendLiveChat(token.current, { message: text, client_id: clientId, language: locale, after: last.current, ...guestOf.current }, image)
      take(state)
      setOpening(openingOf(state))
      discard(clientId)
      setFetched(true)
      return { kind: 'ok' }
    } catch (error) {
      const code = error instanceof ApiError ? error.code : ''
      const details = error instanceof ApiError && error.status === 422 ? (error.details as Record<string, string[]>) : {}
      if (code === 'LIVE_CHAT_TOKEN' || details.name || details.phone) {
        if (code === 'LIVE_CHAT_TOKEN') drop()
        // Asked again with the form; the text and the picture go back into the box.
        discard(clientId)
        return { kind: 'guest', errors: Object.fromEntries(Object.entries(details).map(([key, value]) => [key, value[0] ?? ''])) }
      }
      const reason = code === 'LIVE_CHAT_OFF' ? 'off' : error instanceof ApiError && error.status === 429 ? 'busy' : image && error instanceof ApiError && (error.status === 422 || error.status === 413) ? 'picture' : 'failed'
      setOutgoing((now) => now.map((o) => (o.clientId === clientId ? { ...o, state: 'failed', reason } : o)))
      return { kind: 'failed' }
    }
  }, [discard, drop, locale, take])

  return {
    chat,
    messages,
    outgoing,
    loading: open && !fetched,
    unread: messages.filter((message) => message.role === 'staff' && message.position > seen).length,
    opening,
    send: (text, guest, image) => post({ clientId: randomId(), text, image }, guest),
    retry: (clientId) => {
      const failed = outgoing.find((o) => o.clientId === clientId)
      return failed ? post(failed) : Promise.resolve({ kind: 'failed' })
    },
    discard,
  }
}

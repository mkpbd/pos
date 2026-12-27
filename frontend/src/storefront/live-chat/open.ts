/** Anything on the page may open the live chat (the shop assistant's "Chat with our staff"); its button listens. */
const OPEN_EVENT = 'sf:live-chat-open'

export const openLiveChat = () => window.dispatchEvent(new Event(OPEN_EVENT))

export function onOpenLiveChat(listener: () => void): () => void {
  window.addEventListener(OPEN_EVENT, listener)
  return () => window.removeEventListener(OPEN_EVENT, listener)
}

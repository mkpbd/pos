import type { MessageKey } from '../i18n/en'
import type { Translate } from '../i18n/translate'
import type { ChatCard, LiveChatMessage } from './api'

const CARD_NAME: Record<ChatCard['type'], MessageKey> = { product: 'livechat.card.product', order: 'livechat.card.order', image: 'livechat.card.image' }

export const cardName = (t: Translate, type: ChatCard['type']): string => t(CARD_NAME[type])

/** A message in words: for reading out. */
export function messageInWords(t: Translate, message: LiveChatMessage): string {
  const { card } = message
  const name = card && (card.type === 'product' && card.product ? `${cardName(t, card.type)}: ${card.product.name}` : cardName(t, card.type))
  return [name, message.text].filter(Boolean).join('. ')
}

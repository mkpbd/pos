import type { AdminTranslate } from '@/i18n/types'
import type { ChatCard } from '@/storefront/live-chat/api'

/** LC1b: a message without words, in the list and read out. */
export const cardLabel = (t: AdminTranslate, type: ChatCard['type']): string => t(`liveChats.card.${type}`)

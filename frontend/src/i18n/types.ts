import type { Message, MessageVars } from '@/lib/i18n/types'
import type { en } from './en'

export type AdminMessageKey = keyof typeof en
export type AdminDictionary = Readonly<Record<AdminMessageKey, Message>>
export type AdminTranslate = (key: AdminMessageKey, vars?: MessageVars) => string

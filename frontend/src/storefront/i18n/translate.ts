import { createTranslator as createSharedTranslator } from '@/lib/i18n/translate'
import { en, type MessageKey } from './en'
import type { DigitOptions } from './format'
import type { Message, MessageVars } from './types'

export { interpolate } from '@/lib/i18n/translate'

export type Dictionary = Readonly<Record<MessageKey, Message>>

/**
 * `t(key, vars?)`: the message for the locale (English when a key is somehow missing), with
 * `{name}` placeholders filled. A plural message picks its form from `vars.count`.
 */
export type Translate = (key: MessageKey, vars?: MessageVars) => string

export function createTranslator(dictionary: Dictionary, digits: DigitOptions): Translate {
  return createSharedTranslator(dictionary, en, digits)
}

export function isMessageKey(value: string): value is MessageKey {
  return Object.hasOwn(en, value)
}

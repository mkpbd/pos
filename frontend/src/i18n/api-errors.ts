import { ApiError } from '@/lib/api/client'
import type { MessageVars } from '@/lib/i18n/types'
import { en } from './en'
import type { AdminMessageKey } from './types'
import { currentI18n, type I18n } from './use-i18n'

/**
 * A failure as the user should read it (BN1). The server writes business-rule messages in English
 * until BN4, so in Bangla a known `error.code` is shown from the dictionary (`errors.<CODE>`, with
 * `details` values in its placeholders); unknown codes, or a code whose message needs a detail the
 * server did not send, fall back to the server's message. Validation messages (VALIDATION_FAILED
 * field errors) already come back in the user's language. English shows the server's message, as
 * before.
 */
export function errorMessage(error: unknown, i18n: I18n = currentI18n()): string {
  if (!(error instanceof Error)) return i18n.t('common.error.generic')
  if (i18n.locale === 'en' || !(error instanceof ApiError)) return error.message
  const key = `errors.${error.code}`
  if (!Object.hasOwn(en, key)) return error.message
  // AP-02: one code sent with several messages names the rule in `details.reason`.
  const reason = typeof error.details.reason === 'string' ? `${key}.${error.details.reason}` : null
  const text = i18n.t((reason !== null && Object.hasOwn(en, reason) ? reason : key) as AdminMessageKey, detailVars(error.details))
  return /\{\w+\}/.test(text) ? error.message : text
}

/** Text and number details (amounts are decimal strings and stay exact). */
function detailVars(details: Record<string, unknown>): MessageVars {
  const vars: MessageVars = {}
  for (const [name, value] of Object.entries(details)) {
    if (typeof value === 'string') vars[name] = value
    else if (typeof value === 'number') vars[name] = String(value)
  }
  return vars
}

/** The error codes with a dictionary message (tests, and screens that want to know). */
export function hasErrorMessage(code: string): boolean {
  return Object.hasOwn(en, `errors.${code}`)
}

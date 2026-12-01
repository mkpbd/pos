import { formatNumber, type DigitOptions } from './format'
import type { Locale } from './locales'
import type { Message, MessageVars } from './types'

/**
 * The shared translator (ADR-011): `{name}` placeholders, numbers formatted for the locale, and
 * plural messages picked by `vars.count` through Intl.PluralRules. Used by the storefront and the
 * admin, each with its own dictionaries.
 */

const PLACEHOLDER = /\{(\w+)\}/g
const pluralRules = new Map<Locale, Intl.PluralRules>()

function pluralCategory(locale: Locale, count: number): 'one' | 'other' {
  let rules = pluralRules.get(locale)
  if (!rules) {
    rules = new Intl.PluralRules(locale)
    pluralRules.set(locale, rules)
  }
  return rules.select(count) === 'one' ? 'one' : 'other'
}

export function interpolate(text: string, vars: MessageVars | undefined, digits: DigitOptions): string {
  if (!vars) return text
  return text.replace(PLACEHOLDER, (match, name: string) => {
    if (!(name in vars)) return match
    const value = vars[name]
    return typeof value === 'number' ? formatNumber(value, {}, digits) : String(value)
  })
}

/**
 * `t(key, vars?)`: the message from `dictionary` (from `fallback` when a key is somehow missing,
 * the key itself when both lack it), placeholders filled.
 */
export function createTranslator<K extends string>(
  dictionary: Readonly<Record<K, Message>>,
  fallback: Readonly<Record<K, Message>>,
  digits: DigitOptions,
): (key: K, vars?: MessageVars) => string {
  return (key, vars) => {
    const message: Message | undefined = dictionary[key] ?? fallback[key]
    if (message === undefined) return key
    if (typeof message === 'string') return interpolate(message, vars, digits)
    const count = Number(vars?.count ?? 0)
    return interpolate(message[pluralCategory(digits.locale, Number.isFinite(count) ? count : 0)], vars, digits)
  }
}

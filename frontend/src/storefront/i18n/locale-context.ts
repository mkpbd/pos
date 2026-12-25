import { createContext, useContext } from 'react'
import { formatDate, formatDateTime, formatNumber, localizeDigits, type DigitOptions } from './format'
import type { Locale } from './runtime'
import type { Translate } from './translate'
import type { MessageVars } from './types'

/*
 * U2: the language as a component reads it, without the store's dictionaries: for what is drawn on
 * the admin's own pages as well (builder/app/app-page-renderer.tsx). Everything else imports
 * ./locale, which has the same hook and brings the store's English words.
 */

export type LocaleValue = {
  /** The language the store is shown in. */
  locale: Locale
  /** The languages the store offers (the switcher shows when there are two). */
  locales: readonly Locale[]
  defaultLocale: Locale
  /** Bengali digits in Bangla (store setting). */
  banglaDigits: boolean
  /** Switches the store: cookie, `?lang=`, `<html lang>`, and every query refetches in the new language. */
  setLocale: (next: Locale) => void
  t: Translate
  /** A message key (client-side validation messages are keys) translated; any other text (a server message) as it is. */
  translateMessage: (message: string, vars?: MessageVars) => string
  formatNumber: (value: number | string, options?: Intl.NumberFormatOptions) => string
  formatDate: (iso: string | null | undefined, style?: 'medium' | 'long') => string
  formatDateTime: (iso: string | null | undefined) => string
  /** Latin digits in a text as Bengali digits when the store uses them. */
  digits: (text: string) => string
}

/** The formatters that go with a translator. */
export function withFormatters(base: Pick<LocaleValue, 'locale' | 'locales' | 'defaultLocale' | 'banglaDigits' | 'setLocale' | 't' | 'translateMessage'>): LocaleValue {
  const digitOptions: DigitOptions = { locale: base.locale, banglaDigits: base.banglaDigits }
  return {
    ...base,
    formatNumber: (value, numberOptions) => formatNumber(value, numberOptions, digitOptions),
    formatDate: (iso, style) => formatDate(iso, style, digitOptions),
    formatDateTime: (iso) => formatDateTime(iso, digitOptions),
    digits: (text) => localizeDigits(text, digitOptions),
  }
}

export const LocaleContext = createContext<LocaleValue | null>(null)

let outside: (() => LocaleValue) | null = null

/** What `useLocale` gives where nothing provides a language (isolated component tests); set by ./locale. */
export function provideOutsideStore(read: () => LocaleValue) {
  outside = read
}

/** The storefront's language: `t()`, formatters and the switcher action, provided by the storefront layout. */
export function useLocale(): LocaleValue {
  const value = useContext(LocaleContext) ?? outside?.()
  if (!value) throw new Error('a store component needs a language (LocaleContext)')
  return value
}

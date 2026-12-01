import { createTranslator } from '@/lib/i18n/translate'
import { formatNumber, type DigitOptions } from '@/lib/i18n/format'
import type { Locale } from '@/lib/i18n/locales'
import type { MessageVars } from '@/lib/i18n/types'
import { formatMoney } from '@/lib/money'
import { en } from './en'
import { useI18nStore } from './runtime'
import type { AdminDictionary, AdminMessageKey, AdminTranslate } from './types'

/**
 * The admin's texts and formatters for the current language (BN1). English output is exactly
 * what the screens printed before translation (`formatMoney`, the browser's `toLocale*String`);
 * Bangla uses `bn-BD` with Latin digits (cashiers type Latin numbers), lakh grouping and ৳ first.
 */
export type I18n = {
  locale: Locale
  t: AdminTranslate
  /** A message key (client-side validation messages are keys) translated; any other text (from the server) as it is. */
  message: (text: string) => string
  /** "1234.5" → "BDT 1,234.50" (English) / "৳1,234.50" (Bangla); "—" when empty. Never through a float. */
  money: (amount: string | null | undefined, currency?: string, decimals?: number) => string
  /** A number or decimal string with grouping; other text unchanged. */
  number: (value: number | string, options?: Intl.NumberFormatOptions) => string
  dateTime: (value: string | number | Date, options?: Intl.DateTimeFormatOptions) => string
  date: (value: string | number | Date, options?: Intl.DateTimeFormatOptions) => string
  time: (value: string | number | Date, options?: Intl.DateTimeFormatOptions) => string
}

const BN_TAG = 'bn-BD'
const DECIMAL = /^(-)?(\d+(?:\.\d+)?)$/

function isMessageKey(text: string): text is AdminMessageKey {
  return Object.hasOwn(en, text)
}

function bnMoney(amount: string, currency: string | undefined, decimals: number, digits: DigitOptions): string {
  const match = DECIMAL.exec(amount.trim())
  if (!match) return amount
  const body = formatNumber(match[2] as string, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }, digits)
  const symbol = currency === undefined ? '' : currency === 'BDT' ? '৳' : `${currency} `
  return `${match[1] ?? ''}${symbol}${body}`
}

function build(locale: Locale, dictionary: AdminDictionary): I18n {
  const digits: DigitOptions = { locale, banglaDigits: false }
  const t = createTranslator(dictionary, en, digits)
  const bangla = locale === 'bn'
  const tag = bangla ? BN_TAG : undefined
  const withDigits = (options?: Intl.DateTimeFormatOptions) => (bangla ? { ...options, numberingSystem: 'latn' } : options)

  return {
    locale,
    t,
    message: (text) => (isMessageKey(text) ? t(text) : text),
    money: (amount, currency, decimals = 2) =>
      !bangla || amount === null || amount === undefined || amount === '' ? formatMoney(amount, currency, decimals) : bnMoney(amount, currency, decimals, digits),
    number: (value, options) => (bangla ? formatNumber(value, options ?? {}, digits) : typeof value === 'number' ? value.toLocaleString(undefined, options) : formatNumber(value, options ?? {}, digits)),
    dateTime: (value, options) => new Date(value).toLocaleString(tag, withDigits(options)),
    date: (value, options) => new Date(value).toLocaleDateString(tag, withDigits(options)),
    time: (value, options) => new Date(value).toLocaleTimeString(tag, withDigits(options)),
  }
}

const cache = new WeakMap<AdminDictionary, I18n>()

function i18nFor(locale: Locale, dictionary: AdminDictionary): I18n {
  let value = cache.get(dictionary)
  if (!value || value.locale !== locale) {
    value = build(locale, dictionary)
    cache.set(dictionary, value)
  }
  return value
}

/** Texts and formatters; the component re-renders in place when the language changes. */
export function useI18n(): I18n {
  const locale = useI18nStore((s) => s.locale)
  const dictionary = useI18nStore((s) => s.dictionary)
  return i18nFor(locale, dictionary)
}

export function useT(): AdminTranslate {
  return useI18n().t
}

/** The same outside render (event handlers, toasts, helpers): the language on screen right now. */
export function currentI18n(): I18n {
  const { locale, dictionary } = useI18nStore.getState()
  return i18nFor(locale, dictionary)
}

/** `t()` outside render. */
export function translate(key: AdminMessageKey, vars?: MessageVars): string {
  return currentI18n().t(key, vars)
}

/**
 * Locale state shared by code that runs outside React's render (the HTTP client adds `lang` to
 * every /store/* request; price and date helpers pick their digits). The storefront layout is
 * the only writer: it resolves the locale (URL `?lang=` > `lang` cookie > the store's default)
 * and publishes it here before its children render (ADR-011).
 */

import type { Locale } from '@/lib/i18n/locales'

export { LANG_COOKIE, LOCALES, parseLocale, readLangCookie, writeLangCookie, type Locale } from '@/lib/i18n/locales'

export type LocaleRuntime = {
  /** The `lang` sent to the store API; null until known (the first bootstrap then gets the store default). */
  lang: Locale | null
  /** Bengali digits for numbers, prices and dates (bn only, when the store turned them on). */
  banglaDigits: boolean
}

let runtime: LocaleRuntime = { lang: null, banglaDigits: false }

export function getLocaleRuntime(): LocaleRuntime {
  return runtime
}

export function setLocaleRuntime(next: LocaleRuntime) {
  if (next.lang !== runtime.lang || next.banglaDigits !== runtime.banglaDigits) runtime = { ...next }
}

/** The locale formatting helpers use: the published one, else English. */
export function runtimeLocale(): Locale {
  return runtime.lang ?? 'en'
}

/** Tests: back to an unknown locale with Latin digits. */
export function resetLocaleRuntime() {
  runtime = { lang: null, banglaDigits: false }
}

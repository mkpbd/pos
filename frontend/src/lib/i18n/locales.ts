/**
 * The two languages of the app (ADR-011), shared by the storefront and the admin, and the
 * storefront's `lang` cookie (the admin reads it before sign-in as a hint, never writes it).
 */

export const LOCALES = ['en', 'bn'] as const
export type Locale = (typeof LOCALES)[number]

export const LANG_COOKIE = 'lang'
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60

export function parseLocale(value: unknown): Locale | null {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value) ? (value as Locale) : null
}

export function readLangCookie(): Locale | null {
  if (typeof document === 'undefined') return null
  const row = document.cookie.split('; ').find((entry) => entry.startsWith(`${LANG_COOKIE}=`))
  return row ? parseLocale(decodeURIComponent(row.slice(LANG_COOKIE.length + 1))) : null
}

/** Remembers the shopper's language for a year (the shell reads it on the next visit). */
export function writeLangCookie(locale: Locale) {
  document.cookie = `${LANG_COOKIE}=${locale}; max-age=${ONE_YEAR_SECONDS}; path=/; SameSite=Lax`
}

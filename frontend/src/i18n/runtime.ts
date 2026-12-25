import { create } from 'zustand'
import { parseLocale, readLangCookie, type Locale } from '@/lib/i18n/locales'
import { en } from './en'
import type { AdminDictionary } from './types'

/**
 * The admin's language (BN1, ADR-011 machinery): one store read by every translated component
 * (`useI18n()`), by the API client (`X-Locale`) and by code outside render (toasts).
 *
 * - Signed in: the user's `locale` from the session payload (`RequireAuth` applies it).
 * - Before sign-in: the last choice on this device (localStorage), else the storefront's `lang`
 *   cookie as a hint, else English. The admin never writes the cookie (that is the shopper's).
 *
 * English ships with the app; Bangla is a lazy chunk. A switch keeps the current texts until the
 * new dictionary has loaded, then swaps them in place: nothing unmounts, so open forms and the
 * till cart keep their input.
 */

const STORAGE_KEY = 'pos-locale'

type I18nState = {
  /** The language shown (its dictionary is loaded). */
  locale: Locale
  dictionary: AdminDictionary
  /** The language asked for last (sent as X-Locale; equals `locale` once loaded). */
  requested: Locale
}

export const useI18nStore = create<I18nState>(() => ({ locale: 'en', dictionary: en, requested: 'en' }))

const loaded: Partial<Record<Locale, AdminDictionary>> = { en }
let pendingBangla: Promise<AdminDictionary> | null = null

export function loadAdminDictionary(locale: Locale): Promise<AdminDictionary> {
  const ready = loaded[locale]
  if (ready) return Promise.resolve(ready)
  pendingBangla ??= import('./bn').then(
    (module) => (loaded.bn = module.bn),
    (error: unknown) => {
      pendingBangla = null
      throw error
    },
  )
  return pendingBangla
}

function readStoredLocale(): Locale | null {
  try {
    return parseLocale(localStorage.getItem(STORAGE_KEY))
  } catch {
    return null
  }
}

function rememberLocale(locale: Locale) {
  try {
    localStorage.setItem(STORAGE_KEY, locale)
  } catch {
    // Private mode / blocked storage: the choice lasts for this page only.
  }
}

/** The language this device shows before anyone signs in. */
export function deviceLocale(): Locale {
  return readStoredLocale() ?? readLangCookie() ?? 'en'
}

/** The language for X-Locale (the server uses a signed-in user's stored one anyway). */
export function requestedLocale(): Locale {
  return useI18nStore.getState().requested
}

/**
 * Shows the admin in `next` (and remembers it on this device; `remember: false`: only in this
 * window, the page builder's canvas). Resolves once the texts are on screen; a failed Bangla
 * download keeps the current language and rejects.
 */
export async function setAdminLocale(next: Locale, { remember = true }: { remember?: boolean } = {}): Promise<void> {
  if (remember) rememberLocale(next)
  useI18nStore.setState({ requested: next })
  const dictionary = await loadAdminDictionary(next).catch((error: unknown) => {
    if (useI18nStore.getState().requested === next) useI18nStore.setState((s) => ({ requested: s.locale }))
    throw error
  })
  // A later switch wins over this one.
  if (useI18nStore.getState().requested !== next) return
  useI18nStore.setState({ locale: next, dictionary })
  if (typeof document !== 'undefined') document.documentElement.lang = next
}

/** App start: the device's language, loaded before the first render (no English flash). */
export function initAdminLocale(): Promise<void> {
  const locale = deviceLocale()
  return locale === 'en' ? Promise.resolve() : setAdminLocale(locale).catch(() => undefined)
}

/** Tests: back to English. */
export function resetAdminLocale() {
  useI18nStore.setState({ locale: 'en', dictionary: en, requested: 'en' })
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
  if (typeof document !== 'undefined') document.documentElement.lang = 'en'
}

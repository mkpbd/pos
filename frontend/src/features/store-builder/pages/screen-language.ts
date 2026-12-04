import { createContext } from 'react'
import { currentI18n, useI18n } from '@/i18n/use-i18n'
import { formatDate, formatNumber, translate, translateCount, type CountKey, type MessageKey, type MessageValues, type ScreenLang } from './messages'

/*
 * The language of the Page builder screens (B7): BN3c — the admin's language (`useI18n().locale`),
 * switched in the profile like the rest of the admin. The builder's own English / বাংলা switch is
 * gone (the old `pos.storeBuilder.pagesLang` choice is ignored); its dictionaries (./messages.ts,
 * ./import-words.ts, ../wizard/wizard-words.ts, …) now follow the admin language.
 */

const GUIDE_KEY = 'pos.storeBuilder.guideHidden'

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch {
    // Private mode or storage turned off: the choice lasts until the page is left.
  }
}

const screenLang = (locale: string): ScreenLang => (locale === 'bn' ? 'bn' : 'en')

/** The builder's language outside render (the admin language right now). */
export function storedScreenLang(): ScreenLang {
  return screenLang(currentI18n().locale)
}

export const storedGuideHidden = () => read(GUIDE_KEY) === '1'

export const rememberGuideHidden = (hidden: boolean) => write(GUIDE_KEY, hidden ? '1' : null)

/**
 * Compatibility only (the Festivals page, BN3b, still provides it): the builder reads the admin
 * language directly, so this context no longer decides anything.
 */
export type ScreenLanguage = { lang: ScreenLang; setLang: (lang: ScreenLang) => void }
export const ScreenLangContext = createContext<ScreenLanguage>({ lang: 'en', setLang: () => {} })

export function useScreenText() {
  const lang = screenLang(useI18n().locale)
  return {
    lang,
    t: (key: MessageKey, values?: MessageValues) => translate(lang, key, values),
    tc: (key: CountKey, count: number, values?: MessageValues) => translateCount(lang, key, count, values),
    num: (value: number) => formatNumber(lang, value),
    date: (iso: string | null | undefined, withTime = false) => formatDate(lang, iso, withTime),
  }
}

export type ScreenText = ReturnType<typeof useScreenText>

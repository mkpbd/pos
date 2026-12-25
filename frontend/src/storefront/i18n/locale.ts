import type { MessageKey } from './en'
import { loadedDictionary } from './dictionaries'
import { provideOutsideStore, useLocale, withFormatters, type LocaleValue } from './locale-context'
import { runtimeLocale, getLocaleRuntime, type Locale } from './runtime'
import { createTranslator, isMessageKey, type Dictionary, type Translate } from './translate'

export { LocaleContext, useLocale, type LocaleValue } from './locale-context'

export function buildLocaleValue(options: {
  locale: Locale
  dictionary: Dictionary
  locales: readonly Locale[]
  defaultLocale: Locale
  banglaDigits: boolean
  setLocale: (next: Locale) => void
}): LocaleValue {
  const { dictionary, ...rest } = options
  const t = createTranslator(dictionary, { locale: options.locale, banglaDigits: options.banglaDigits })
  return withFormatters({ ...rest, t, translateMessage: (message, vars) => (isMessageKey(message) ? t(message as MessageKey, vars) : message) })
}

const noop = () => {}

let standIn: { value: LocaleValue; dictionary: Dictionary; banglaDigits: boolean } | null = null

/** Outside the storefront layout (isolated component tests) the published runtime locale is used. */
provideOutsideStore(() => {
  const locale = runtimeLocale()
  const { banglaDigits } = getLocaleRuntime()
  const dictionary = loadedDictionary(locale) ?? loadedDictionary('en')!
  if (standIn?.value.locale !== locale || standIn.dictionary !== dictionary || standIn.banglaDigits !== banglaDigits) {
    standIn = { value: buildLocaleValue({ locale, dictionary, locales: ['en'], defaultLocale: 'en', banglaDigits, setLocale: noop }), dictionary, banglaDigits }
  }
  return standIn.value
})

/** Shorthand for components that only translate. */
export function useT(): Translate {
  return useLocale().t
}

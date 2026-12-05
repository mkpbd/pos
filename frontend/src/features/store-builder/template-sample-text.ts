import { en } from '@/storefront/i18n/en'
import { formatDate, formatNumber, localizeDigits, type DigitOptions } from '@/storefront/i18n/format'
import { createTranslator, type Dictionary } from '@/storefront/i18n/translate'
import { fieldText, type FieldFormatters } from '@/storefront/builder/templates/context'
import type { StorePageContext } from '@/storefront/builder/templates/types'

/*
 * Live text values (the inspector's preview; the canvas draws the same with the store's words).
 * B23a: apart from template-sample-state so the store's English words (about 80 kB) load with the
 * live-text form only, not with the editor.
 */

const EN_DIGITS: DigitOptions = { locale: 'en', banglaDigits: false }

const EN_FORMATTERS: FieldFormatters = {
  t: createTranslator(en as unknown as Dictionary, EN_DIGITS),
  formatNumber: (value) => formatNumber(value, {}, EN_DIGITS),
  formatDate: (iso) => formatDate(iso, 'medium', EN_DIGITS),
  digits: (text) => localizeDigits(text, EN_DIGITS),
}

/** What a live text shows with the sample (without its words before / after), or null when the field has no value. */
export function sampleFieldText(context: StorePageContext | null, field: string, format: Parameters<typeof fieldText>[2], currency?: string | null): string | null {
  try {
    return fieldText(context, field, format, EN_FORMATTERS, currency ?? null)
  } catch {
    return null
  }
}

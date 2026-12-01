import * as shared from '@/lib/i18n/format'
import { getLocaleRuntime, runtimeLocale } from './runtime'

/**
 * Intl formatting for the storefront (ADR-011): the shared formatters (src/lib/i18n/format.ts)
 * with the locale and the store's Bengali-digits setting taken from the published runtime unless
 * given. `en-BD` for English, `bn-BD` for Bangla; Latin digits unless the store turned Bengali
 * digits on.
 */

export type DigitOptions = shared.DigitOptions

function currentOptions(): DigitOptions {
  return { locale: runtimeLocale(), banglaDigits: getLocaleRuntime().banglaDigits }
}

/** A cached Intl.NumberFormat for the locale; null when the options are invalid (e.g. an unknown currency code). */
export function numberFormat(options: Intl.NumberFormatOptions, digits: DigitOptions = currentOptions()): Intl.NumberFormat | null {
  return shared.numberFormat(options, digits)
}

export function dateFormat(options: Intl.DateTimeFormatOptions, digits: DigitOptions = currentOptions()): Intl.DateTimeFormat {
  return shared.dateFormat(options, digits)
}

/** Latin digits in a text as Bengali digits when the locale uses them ("1–24" → "১–২৪"); otherwise unchanged. */
export function localizeDigits(text: string, digits: DigitOptions = currentOptions()): string {
  return shared.localizeDigits(text, digits)
}

/**
 * A number or decimal string with grouping ("1234.5" → "1,234.5"), never through a float for
 * strings. Text that is not a number comes back unchanged.
 */
export function formatNumber(value: number | string, options: Intl.NumberFormatOptions = {}, digits: DigitOptions = currentOptions()): string {
  return shared.formatNumber(value, options, digits)
}

/** "Nov 5, 2026" / "৫ নভে, ২০২৬"; empty for a missing value, the raw text when it is not a date. */
export function formatDate(iso: string | null | undefined, style: 'medium' | 'long' = 'medium', digits: DigitOptions = currentOptions()): string {
  return shared.formatDate(iso, style, digits)
}

/** "Nov 5, 2026, 3:15 PM" in the shopper's time zone; the raw text when it is not a date. */
export function formatDateTime(iso: string | null | undefined, digits: DigitOptions = currentOptions()): string {
  return shared.formatDateTime(iso, digits)
}

/**
 * An amount in the store currency. English keeps Intl's output ("৳1,234.50"); Bangla puts the
 * symbol first as Bangladeshi shops print it ("৳১২,৩৪৫.৫০", Intl would write "১২,৩৪৫.৫০৳").
 * Returns null when the currency is unknown to this browser.
 */
export function formatCurrency(amount: string, currency: string, whole = false, digits: DigitOptions = currentOptions()): string | null {
  return shared.formatCurrency(amount, currency, whole, digits)
}

export { DECIMAL_PATTERN } from '@/lib/i18n/format'

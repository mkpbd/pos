import { useEffect } from 'react'
import { parseLocale } from '@/lib/i18n/locales'
import { setAdminLocale } from './runtime'

/**
 * BN1: shows the admin in the signed-in user's language (from the session payload) and remembers
 * it on the device for the next visit. A missing value (older server) leaves the language alone.
 */
export function useUserLocale(value: string | null | undefined) {
  const locale = parseLocale(value)
  useEffect(() => {
    if (locale) void setAdminLocale(locale).catch(() => undefined)
  }, [locale])
}

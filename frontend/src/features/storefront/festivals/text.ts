import { useI18n } from '@/i18n/use-i18n'
import type { MessageVars } from '@/lib/i18n/types'
import type { FestivalMessageKey } from './messages'

/** The Festivals screen's words in the admin's language (BN3b; Latin digits like the rest of the admin). */
export function useFestivalText() {
  const { t, locale } = useI18n()
  return {
    lang: locale,
    t: (key: FestivalMessageKey, values?: MessageVars) => t(`festivals.${key}`, values),
    num: (value: number | string) => String(value),
  }
}

export type FestivalText = ReturnType<typeof useFestivalText>

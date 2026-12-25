import { useI18n } from '@/i18n/use-i18n'
import type { AppPageDefinition } from './define-page'

/** What an admin page is called, in the reader's language. */
export function usePageName(): (page: AppPageDefinition) => string {
  const { t, locale } = useI18n()
  return ({ title }) => (typeof title === 'string' ? t(title) : title[locale])
}

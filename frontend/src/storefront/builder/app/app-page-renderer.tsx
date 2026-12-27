import { useMemo, useRef, type ReactNode } from 'react'
import type { Locale } from '@/lib/i18n/locales'
import { createTranslator } from '@/lib/i18n/translate'
import { builderNotice as bn } from '../../i18n/bn/builder-notice'
import { builderNotice as en } from '../../i18n/en/builder-notice'
import { LocaleContext, withFormatters, type LocaleValue } from '../../i18n/locale-context'
import type { Translate } from '../../i18n/translate'
import { AccordionElement, IconBoxElement, IconElement, IconListElement, NoticeElement, TabsElement } from '../elements/common'
import { PageFrame, type ElementKit } from '../page-frame'
import type { BuilderPage, RenderElement } from '../types'
import { useViewportDevice } from '../use-viewport-device'
import { AppPartContent } from './app-part'

/*
 * U2: the published design of an application (admin) page: the same frame and the same elements as
 * on store pages, but only those a design may hold (`APP_ELEMENTS` in ../registry.ts), so the shop
 * is not loaded with it. A type added there is added here; app-page-renderer.test.tsx compares.
 */

const ELEMENTS = {
  app_part: AppPartContent,
  icon: IconElement,
  icon_box: IconBoxElement,
  icon_list: IconListElement,
  notice: NoticeElement,
  accordion: AccordionElement,
  tabs: TabsElement,
}

const APP_KIT: ElementKit = {
  element: (element) => {
    if (!Object.hasOwn(ELEMENTS, element.type)) return null
    const Draw = ELEMENTS[element.type as keyof typeof ELEMENTS] as (props: { element: RenderElement }) => ReactNode
    return <Draw element={element} />
  },
}

const noop = () => {}

/** The few words these elements bring themselves ("Please note" on a notice), without the store's dictionaries. */
function wordsOf(locale: Locale): LocaleValue {
  const t = createTranslator<keyof typeof en>(locale === 'bn' ? bn : en, en, { locale, banglaDigits: false }) as Translate
  return withFormatters({ locale, locales: [locale], defaultLocale: locale, banglaDigits: false, setLocale: noop, t, translateMessage: (message) => message })
}

/**
 * Each design has a scope of its own: a window's stands on the page with the page's, and both have a
 * part `p-header`, so the styles of one would reach the other.
 */
const scopeOf = (page: BuilderPage) => `app-${String(page.document?.id ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(-24)}`

export function AppPageRenderer({ page, locale }: { page: BuilderPage; locale: Locale }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const words = useMemo(() => wordsOf(locale), [locale])
  return (
    <LocaleContext value={words}>
      <PageFrame kit={APP_KIT} page={page} sections={page.sections} device={useViewportDevice()} rootRef={rootRef} scope={scopeOf(page)} testId="app-design" motion={false} />
    </LocaleContext>
  )
}

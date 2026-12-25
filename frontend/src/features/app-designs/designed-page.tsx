import { useMemo } from 'react'
import type { Locale } from '@/lib/i18n/locales'
import { MotionModeCtx } from '@/storefront/builder/motion-pause'
import { PageRenderer } from '@/storefront/builder/page-renderer'
import type { BuilderPage } from '@/storefront/builder/types'
import { useDictionary } from '@/storefront/i18n/dictionaries'
import { buildLocaleValue, LocaleContext } from '@/storefront/i18n/locale'
import { AppDesignRoot } from './app-design-root'

const noop = () => {}

/** U1: the published design of an application page, with the builder's own renderer. Loaded only for a page that has one (./app-page.tsx). */
export default function DesignedPage({ design, locale }: { design: BuilderPage; locale: Locale }) {
  // The few words the builder's elements bring themselves ("Warning" on a notice).
  const loaded = useDictionary(locale)
  const words = useMemo(
    () => (loaded ? buildLocaleValue({ locale: loaded.locale, dictionary: loaded.dictionary, locales: [loaded.locale], defaultLocale: loaded.locale, banglaDigits: false, setLocale: noop }) : null),
    [loaded],
  )

  return (
    <LocaleContext value={words}>
      {/* Work screens keep still: no entrances, loops or moving backgrounds. */}
      <MotionModeCtx value="canvas">
        <AppDesignRoot sections={design.sections}>
          <PageRenderer page={design} scope="app" testId="app-design" motion={false} />
        </AppDesignRoot>
      </MotionModeCtx>
    </LocaleContext>
  )
}

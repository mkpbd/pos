import type { Locale } from '@/lib/i18n/locales'
import { AppPageRenderer } from '@/storefront/builder/app/app-page-renderer'
import { MotionModeCtx } from '@/storefront/builder/motion-pause'
import type { BuilderPage } from '@/storefront/builder/types'
import { AppDesignRoot } from './app-design-root'

/** U1: the published design of an application page, with the builder's own renderer. Loaded only for a page that has one (./app-page.tsx). */
export default function DesignedPage({ design, locale }: { design: BuilderPage; locale: Locale }) {
  return (
    // Work screens keep still: no entrances, loops or moving backgrounds.
    <MotionModeCtx value="canvas">
      <AppDesignRoot sections={design.sections}>
        <AppPageRenderer page={design} locale={locale} />
      </AppDesignRoot>
    </MotionModeCtx>
  )
}

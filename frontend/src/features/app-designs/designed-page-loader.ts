import { lazy, type ComponentType } from 'react'
import type { Locale } from '@/lib/i18n/locales'
import type { BuilderPage } from '@/storefront/builder/types'

type Drawn = ComponentType<{ design: BuilderPage; locale: Locale }>

let loaded: Drawn | undefined

/** The code that draws a design (./designed-page.tsx): asked for once, kept for everything after. */
export const loadDesignedPage = () =>
  import('./designed-page').then((module) => {
    loaded = module.default
    return module
  })

const Lazy = lazy(loadDesignedPage)

/**
 * What draws a design. Once the code is there it is drawn in the same go, without a moment of
 * waiting in between: a window whose design stood by (./window-frame.tsx) opens with its inputs.
 */
export const designedPage = (): Drawn => loaded ?? Lazy

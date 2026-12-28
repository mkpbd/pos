import { useMemo } from 'react'
import { colorTokens } from '@/features/admin-styles/compile'
import { useCurrentUserQuery } from '@/features/auth/api'
import { appCanvasUrl } from '@/features/app-designs/canvas/address'
import type { AppPageDefinition } from '@/features/app-designs/define-page'
import { needsRecord, pageAddress } from '@/features/app-designs/record-address'
import { appPage } from '@/features/app-designs/registry'
import { CANVAS_URL } from './canvas-config'
import type { CanvasContext } from './api'

/*
 * U1: the editor on an application (admin) page. The document (`app:<page>`) is edited, saved and
 * published like any other; what differs is around it: the canvas is the real admin page, there is
 * no store theme, and the page's own parts stand in the Add panel.
 */

const APP_KEY = 'app:'

type Doc = { kind: string; key: string }

export const isAppDocument = (doc: Pick<Doc, 'kind'>) => doc.kind === 'app'

/** The application page a document designs; null for the store's documents and a page this version does not have. */
export const appPageOf = (doc: Doc): AppPageDefinition | null => (isAppDocument(doc) && doc.key.startsWith(APP_KEY) ? (appPage(doc.key.slice(APP_KEY.length)) ?? null) : null)

/**
 * The live admin page a document designs (`/admin/customers`; U2: a page of one record with the
 * one remembered on this computer); null for the store's documents and without a record.
 */
export function adminPageUrl(doc: Doc, organization: string): string | null {
  const page = appPageOf(doc)
  const address = page ? pageAddress(page, organization) : null
  return address === null ? null : `/admin${address}`
}

/** The list of admin pages and their designs, where the editor goes back to. */
export const PAGE_DESIGNS_PATH = '/page-designs'

/** Where the document's canvas runs: the admin page itself, else the store's canvas. */
export function canvasUrlOf(doc: Doc, organization: string): string {
  if (!isAppDocument(doc)) return CANVAS_URL
  const page = appPageOf(doc)
  return appCanvasUrl(doc.key.slice(APP_KEY.length), page && needsRecord(page) ? pageAddress(page, organization) : null)
}

/**
 * What the canvas context of the store is for an application page: the admin in its two languages,
 * and the admin's light colours by the builder's role names (index.css; app-design.css maps them
 * the same way) for the colour pickers and the contrast check. Nothing of the store is read.
 */
const BUILT_CONTEXT: CanvasContext = {
  store_url: null,
  locales: ['en', 'bn'],
  bootstrap: {
    store: { name: '', description: null, prices_include_tax: true, locales: ['en', 'bn'], default_locale: 'en' },
    preview: true,
    theme: {
      colors: {
        primary: '#663ffa',
        primary_foreground: '#ffffff',
        accent: '#663ffa',
        accent_foreground: '#ffffff',
        highlight: '#23c6c8',
        sale: '#d63a4c',
        heading: '#313b5e',
        text: '#424e5a',
        canvas: '#f3f3f3',
        surface: '#ffffff',
        border: '#eaedf1',
      },
      typography: { heading_font: 'poppins', body_font: 'poppins' },
      shape: { button_style: 'square', card_radius: 4 },
      layout: { container_width: 1280, sticky_header: false, full_width: true },
      logo: null,
      favicon: null,
      announcement: null,
      footer: { about: null, copyright: null, contact: { email: null, phone: null, address: null }, social: {}, payment_logos: [] },
      custom_css: null,
    },
    menus: {},
  },
}

/** U7: as above, in the colours the admin wears now (the styles this organization published). */
export function useAppCanvasContext(): CanvasContext {
  const styles = useCurrentUserQuery().data?.app_styles
  return useMemo(() => {
    if (!styles) return BUILT_CONTEXT
    const { theme } = BUILT_CONTEXT.bootstrap
    const worn = colorTokens(styles, 'light')
    const from = { primary: 'primary', primary_foreground: 'primary-foreground', accent: 'primary', accent_foreground: 'primary-foreground', heading: 'heading', text: 'foreground', canvas: 'canvas', surface: 'card', border: 'border' } as const
    const colors = { ...theme.colors }
    for (const [role, token] of Object.entries(from)) if (worn[token]) colors[role as keyof typeof from] = worn[token]
    return { ...BUILT_CONTEXT, bootstrap: { ...BUILT_CONTEXT.bootstrap, theme: { ...theme, colors } } }
  }, [styles])
}

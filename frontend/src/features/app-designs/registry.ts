import { customersListPage } from '@/features/customers/pages/customers-page.design'
import type { AppPageDefinition } from './define-page'
import { FRAME_PAGES } from './frames'

/**
 * U1: the application pages that can be designed: those that hand over their parts (each added
 * here in the same change that draws it through `AppPage`) and, U2, all others as a whole.
 * `manifest.test.ts` asks for a new app-pages.json when something changes.
 */
export const APP_PAGES: readonly AppPageDefinition[] = [customersListPage, ...FRAME_PAGES]

const byId = new Map(APP_PAGES.map((page) => [page.id, page]))

export const appPage = (id: string | null | undefined): AppPageDefinition | undefined => (id ? byId.get(id) : undefined)

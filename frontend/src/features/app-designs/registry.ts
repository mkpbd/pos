import { customersListPage } from '@/features/customers/pages/customers-page.design'
import type { AppPageDefinition } from './define-page'

/**
 * U1: the application pages that can be designed. A page is added here in the same change that
 * draws it through `AppPage`; `manifest.test.ts` then asks for a new app-pages.json.
 */
export const APP_PAGES: readonly AppPageDefinition[] = [customersListPage]

export function appPage(id: string | null | undefined): AppPageDefinition | undefined {
  return APP_PAGES.find((page) => page.id === id)
}

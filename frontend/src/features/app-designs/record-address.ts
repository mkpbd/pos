import type { AppPageDefinition } from './define-page'

/*
 * U2: a page such as "One sale" needs a record to be shown on the builder's canvas. "Design this
 * page" on an open sale remembers its address, on this computer only and for each organization;
 * the canvas and "Open the page" use it. The design itself never holds a record.
 */

const KEY = 'pos.page-designs.records'

type Remembered = Record<string, Record<string, string>>

function read(): Remembered {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '{}')
    return typeof value === 'object' && value !== null ? (value as Remembered) : {}
  } catch {
    return {}
  }
}

/** What is remembered for a window is the record of the page it is opened from. */
const keyOf = (page: AppPageDefinition) => page.window?.page ?? page.id

/** The page's own address without an optional record (`/content/forms/:submissionId?` → `/content/forms`). */
const plainRoute = (page: AppPageDefinition) => page.route.replace(/\/:[^/]+\?$/, '')

/** Whether the page shows one record, so it cannot be opened without one. */
export const needsRecord = (page: AppPageDefinition) => plainRoute(page).includes('/:')

export function rememberRecord(page: AppPageDefinition, organization: string, address: string): void {
  if (!needsRecord(page)) return
  const all = read()
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...all, [organization]: { ...all[organization], [keyOf(page)]: address } }))
  } catch {
    // No room or not allowed: the canvas asks for a record again.
  }
}

/** Where the page can be opened (`/sales`, or the remembered `/sales/0197…`); null: it needs a record and none is remembered. */
export function pageAddress(page: AppPageDefinition, organization: string): string | null {
  if (!needsRecord(page)) return plainRoute(page)
  const address: unknown = read()[organization]?.[keyOf(page)]
  return typeof address === 'string' && address.startsWith('/') ? address : null
}

/** Where such a record is found: the nearest page above without one (`/sales/:saleId/return` → `/sales`). */
export const listAddress = (page: AppPageDefinition) => page.route.slice(0, page.route.indexOf('/:'))

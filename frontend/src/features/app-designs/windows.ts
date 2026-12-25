import { customerGroupWindowParts, customerWindowParts } from '@/features/customers/components/customer-windows.design'
import type { AppPageDefinition, AppPartDefinition, PageName } from './define-page'
import type { Frame } from './frames'

/*
 * U5b: the windows (dialogs, sheets) that can be designed. A window is a small page of its own: it
 * has a definition file beside it (`<window>.design.ts`), its `Dialog` carries its id
 * (components/common/page-window.tsx), and its design is a document of its own (`app:<id>`). It is
 * listed with the page it is opened from, whose address and permissions are also its own.
 *
 * Not here: windows that only ask "are you sure?" (`ConfirmDialog`), which say what they are about
 * in words of the moment, and windows of protected functions (payments, stock, the ledger, access),
 * which come with their pages (U8).
 */

const named = (en: string, bn: string): PageName => ({ en, bn })

type Window = readonly [id: string, page: string, title: PageName, parts: AppPageDefinition['parts']]

const WINDOWS: readonly Window[] = [
  ['window.customers.customer', 'customers.list', named('Customer: new and edit', 'কাস্টমার: নতুন ও এডিট'), customerWindowParts],
  ['window.customers.group', 'customers.list', named('Customer group: new and edit', 'কাস্টমার গ্রুপ: নতুন ও এডিট'), customerGroupWindowParts],
]

/** The window as one part, as every page has it (U2): it stays as it is, with content around it. */
const WHOLE: AppPartDefinition = { label: 'appDesigns.part.window', class: 'functional', whole: true }

/** The parts each window marks, by its id. */
export const WINDOW_PARTS: Readonly<Record<string, AppPageDefinition['parts']>> = Object.fromEntries(WINDOWS.map(([id, , , parts]) => [id, parts]))

/** The windows as pages: each with the address and the group of the page it is opened from. */
export function windowsOf(frames: readonly Frame[]): AppPageDefinition[] {
  return WINDOWS.flatMap(([id, page, title, parts]) => {
    const host = frames.find((frame) => frame.id === page)
    return host ? [{ id, title, group: host.group, route: host.route, window: { page }, parts: { ...parts, page: WHOLE } }] : []
  })
}

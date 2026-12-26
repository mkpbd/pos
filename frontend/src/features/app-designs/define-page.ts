import type { AdminMessageKey } from '@/i18n/types'

/*
 * U1: what the page builder knows of an application (admin) page: its blocks ("parts") and what
 * each of them shows ("fields": columns, inputs, buttons, tabs). ./frames.ts lists the pages; one
 * whose parts are marked (components/common/page-part.tsx) has a definition file beside it
 * (`<page>.design.ts`, short forms in ./parts.ts), the others are designed as a whole (U2).
 * ./registry.ts puts them together, and the server checks designs against the same list (backend
 * app-pages.json, written from the registry — see ./manifest.ts).
 *
 * A design stores only ids and looks. Data, permissions, actions and rules stay in the page.
 */

export type AppFieldDefinition = {
  /** What the editor calls it (and, for a column, usually its heading). */
  label: AdminMessageKey
  /** The page cannot do without it: never hidden. */
  required?: true
  /** `false`: it has no words of its own to change (an icon, a menu, a text made of live data). */
  words?: false
  /** A column whose width can be set. */
  width?: true
  /** U5: an input whose help text can be written here. */
  help?: true
  /** U5: an input or a value that can take more or less of its row. */
  span?: true
  /** It has one place in its part, so it cannot be moved. */
  fixed?: true
  /** Earlier ids, so saved designs keep working after a rename. */
  was?: readonly string[]
}

export type AppPartDefinition = {
  label: AdminMessageKey
  /** `protected`: placed, named and styled only — never hidden or left out (payments, stock, ledger …). */
  class: 'functional' | 'protected'
  /** A design cannot go live without it (one that holds the page as a whole can). */
  required?: true
  /** The page as a whole (U2), in place of all other parts. */
  whole?: true
  /** Pixels under the part on the standard page beyond the usual 16 (the starting design keeps them). */
  gap?: number
  /** U6: the greatest width of the part where the page is wider (`48rem`): it stands at the left then (the starting design keeps it). */
  width?: string
  was?: readonly string[]
  fields?: Readonly<Record<string, AppFieldDefinition>>
}

/** U5: a column of a row: its part of the row in %, also per device where it is another, and its parts from top to bottom. */
export type PartColumn = { readonly width: { readonly base: number; readonly laptop?: number; readonly tablet?: number }; readonly parts: readonly string[] }

/** U5: how the parts stand on the page, beyond one below the other in its full width. */
export type AppPageLayout = {
  /** The greatest width of the page, which stands in the middle then (`64rem`). */
  readonly width?: string
  /** What stands side by side. */
  readonly rows?: readonly { readonly columns: readonly PartColumn[] }[]
}

/** A page's name in the list of page designs: one the admin has already, or its own in both languages. */
export type PageName = AdminMessageKey | { readonly en: string; readonly bn: string }

export type AppPageDefinition = {
  /** `<module>.<page>`; the document key is `app:<id>`. */
  id: string
  title: PageName
  /** The part of the admin it stands under in the list of page designs. */
  group: AdminMessageKey
  /** The page's address in the admin. Who may open it (and so design it) is what its route asks for (app/routes.tsx). */
  route: string
  /** In the order they stand on the page. */
  parts: Readonly<Record<string, AppPartDefinition>>
  layout?: AppPageLayout
  /**
   * U5b: a window (a dialog, a sheet) and the page it is opened from. Its design is a document of
   * its own (`app:<id>`); `route` and `group` are that page's: where the window is found, and who
   * may design it.
   */
  window?: { readonly page: string }
}

/** The part that is the page as a whole. */
export const wholePart = (page: AppPageDefinition): string | undefined => Object.keys(page.parts).find((id) => page.parts[id]!.whole)

/** U5: the page's own parts as they stand on it: each by itself, or the columns of the row it is in. */
export function arrangementOf(page: AppPageDefinition): (string | readonly PartColumn[])[] {
  const rowOf = (id: string) => page.layout?.rows?.find((row) => row.columns.some((column) => column.parts.includes(id)))
  const single = Object.keys(page.parts).filter((id) => id !== wholePart(page))
  return [...new Set(single.map((id) => rowOf(id)?.columns ?? id))]
}

/** Whether a design that has the part can never leave it out. */
export const isNeeded = (part: AppPartDefinition): boolean => part.required === true || part.class === 'protected' || part.whole === true

/** The parts a design has to hold: the page as a whole when it is placed (or has no other part), else each part the page cannot do without. */
export function needsOf(page: AppPageDefinition, placed: (id: string) => boolean): string[] {
  const whole = wholePart(page)
  const single = Object.keys(page.parts).filter((id) => id !== whole && isNeeded(page.parts[id]!))
  return whole !== undefined && (single.length === 0 || placed(whole)) ? [whole] : single
}

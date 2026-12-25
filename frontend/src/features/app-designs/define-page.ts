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
  was?: readonly string[]
  fields?: Readonly<Record<string, AppFieldDefinition>>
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
}

/** The part that is the page as a whole. */
export const wholePart = (page: AppPageDefinition): string | undefined => Object.keys(page.parts).find((id) => page.parts[id]!.whole)

/** Whether a design that has the part can never leave it out. */
export const isNeeded = (part: AppPartDefinition): boolean => part.required === true || part.class === 'protected' || part.whole === true

/** The parts a design has to hold: the page as a whole when it is placed (or has no other part), else each part the page cannot do without. */
export function needsOf(page: AppPageDefinition, placed: (id: string) => boolean): string[] {
  const whole = wholePart(page)
  const single = Object.keys(page.parts).filter((id) => id !== whole && isNeeded(page.parts[id]!))
  return whole !== undefined && (single.length === 0 || placed(whole)) ? [whole] : single
}

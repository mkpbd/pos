import type { AdminMessageKey } from '@/i18n/types'

/*
 * U1: what the page builder knows of an application (admin) page: its blocks ("parts") and what
 * each of them shows ("fields": columns, inputs, buttons, tabs). One definition file sits beside
 * each page that hands over its parts; ./frames.ts has the others, whose title, description and
 * surroundings alone can be designed (U2). ./registry.ts lists them all, and the server checks
 * designs against the same list (backend app-pages.json, written from the registry — see
 * ./manifest.ts).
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
  /** A design cannot go live without it. */
  required?: true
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

export type PartId<P extends AppPageDefinition> = keyof P['parts'] & string
export type FieldId<P extends AppPageDefinition, K extends PartId<P>> = P['parts'][K] extends { fields: infer F } ? keyof F & string : never

/** Keeps the literal ids, so a page's parts and fields are checked by TypeScript. */
export function definePage<const P extends AppPageDefinition>(page: P): P {
  return page
}

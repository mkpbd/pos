import { createContext, use, type ReactNode } from 'react'
import type { PageHead } from './page-head'

/*
 * U4: what the marks of a page (./page-part.tsx, `column` in ui/table.tsx) ask of its design. The
 * contexts are null on a page without one, and then a mark does nothing. The answers come from
 * features/app-designs, which is loaded only for a page with a design.
 */

/** The design's words, or the page's own. */
export type Words = (standard: string) => string

/** U5: the design's help text of an input, or the page's own. */
export type Help = (standard?: ReactNode) => ReactNode

/** What a design says of one part of a page. */
export type PartView = {
  head: PageHead
  /** The `PageItem`s of a row in the design's order; what is no item stays after what it stood after. */
  items: (row: ReactNode) => ReactNode
  /** U5: the same for inputs, with a width for each: a grid of their own once the design changes how they stand. */
  fields: (row: ReactNode, look: string | undefined) => { row: ReactNode; look: string | undefined }
  /** The design's words of an item, or the page's own. */
  words: (id: string, standard: string) => string
  /** One of them; nothing when the design leaves it out, unless it `stays` (an input with an error, a warning). */
  item: (id: string, draw: (words: Words, help: Help) => ReactNode, stays: boolean) => ReactNode
  /** The cells of a table row in the design's order, the headings with its words and widths. */
  cells: (row: ReactNode) => ReactNode
}

export const PartViewCtx = createContext<PartView | null>(null)

/** U5: the design's words of an item where the page says them once more: the name of a region with a `heading`. */
export function useItemWords(): PartView['words'] {
  const view = use(PartViewCtx)
  return (id, standard) => view?.words(id, standard) ?? standard
}

/** Where a design puts a part. */
export type PartPlace = { element: HTMLElement; view: PartView }

export type PagePlaces = {
  /** On the editor's canvas: everything shows, nothing runs. */
  canvas: boolean
  /** Whether the page's definition has the part; one it does not have stays where the page draws it. */
  knows: (id: string) => boolean
  /** Undefined: the design does without the part. */
  at: (id: string) => PartPlace | undefined
  /** U5: the parts the design hides on the device in use. */
  hidden: ReadonlySet<string>
  /** U5: whether the part shows one of these inputs, or is one itself (a list of lines, of options). */
  shows: (id: string, inputs: ReadonlySet<string>) => boolean
  /** U5: the parts stand in a tab, whose text is smaller (`text-sm`, ui/tabs.tsx). */
  small?: boolean
}

export const PagePlacesCtx = createContext<PagePlaces | null>(null)

/** U5: whether a part shows, for what leads to it on the page (a link, a menu of its sections): a design can leave it out, or hide it on a device. */
export function usePartShows(): (id: string) => boolean {
  const design = use(PagePlacesCtx)
  return (id) => !design?.knows(id) || (design.at(id) !== undefined && !design.hidden.has(id))
}

/** U5: what stands around a part on a page with a design: its form's id and the inputs that had an error since it was opened; whether it is switched off, behind another tab, or still shows what was before (`aria-busy`). */
export type PartForm = { id: string | undefined; failed: ReadonlySet<string>; off?: boolean; away?: boolean; busy?: boolean }

export const PartFormCtx = createContext<PartForm | null>(null)

import { createContext, type ReactNode } from 'react'
import type { PageHead } from './page-head'

/*
 * U4: what the marks of a page (./page-part.tsx, `column` in ui/table.tsx) ask of its design. Both
 * contexts are null on a page without one, and then a mark does nothing. The answers come from
 * features/app-designs, which is loaded only for a page with a design.
 */

/** The design's words, or the page's own. */
export type Words = (standard: string) => string

/** What a design says of one part of a page. */
export type PartView = {
  head: PageHead
  /** The `PageItem`s of a row in the design's order; what is no item stays after what it stood after. */
  items: (row: ReactNode) => ReactNode
  /** One of them; nothing when the design leaves it out. */
  item: (id: string, draw: (words: Words) => ReactNode) => ReactNode
  /** The cells of a table row in the design's order, the headings with its words and widths. */
  cells: (row: ReactNode) => ReactNode
}

export const PartViewCtx = createContext<PartView | null>(null)

/** Where a design puts a part. */
export type PartPlace = { element: HTMLElement; view: PartView }

export type PagePlaces = {
  /** On the editor's canvas: everything shows, nothing runs. */
  canvas: boolean
  /** Whether the page's definition has the part; one it does not have stays where the page draws it. */
  knows: (id: string) => boolean
  /** Undefined: the design does without the part. */
  at: (id: string) => PartPlace | undefined
}

export const PagePlacesCtx = createContext<PagePlaces | null>(null)

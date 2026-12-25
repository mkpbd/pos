import { createContext, type ReactNode } from 'react'

/*
 * U5b: a window opened from a page (a dialog, a sheet) can have a design of its own, as a page has.
 * Its `Dialog` says which window it is (`window="window.customers.customer"`, the id of its
 * definition in features/app-designs/windows.ts); its title, description and row of buttons mark
 * themselves (components/ui/dialog.tsx), what is between them is marked as on a page (./page-part.tsx).
 *
 * The admin switches the designs of windows on once, when it starts (main.tsx). Anywhere else, and
 * for a window without a published design, the marks add nothing: no element, no request, no code.
 */

export type WindowDesigns = {
  /** The window's content, drawn by its design if it has one. */
  draw: (id: string, content: ReactNode) => ReactNode
  /** On the editor's canvas of this window: it stands open there. */
  open: (id: string) => boolean
  /**
   * Beside a window while the page it is opened from is open (nothing to see): what gets its design
   * ready, so the window opens drawn at once. Only a window that is on the page before it opens has it.
   */
  ready?: (id: string) => ReactNode
}

let designs: WindowDesigns | null = null

export function setWindowDesigns(next: WindowDesigns | null): void {
  designs = next
}

/** The designs of windows, where they are switched on. */
export const windowDesigns = (): WindowDesigns | null => designs

/** Whether the page builder shows this window right now, so the page has to have it there (a tab to choose, a record to pick). */
export const isOpenForDesign = (id: string | undefined): boolean => id !== undefined && designs?.open(id) === true

/** The window a dialog's or a sheet's content belongs to; null: one without a design of its own. */
export const WindowCtx = createContext<string | null>(null)

import { createContext, useContext } from 'react'

/** PB3: a point in window px (where a right-click happened, or a node's place for the menu key). */
export type MenuPoint = { x: number; y: number }

/**
 * PB3: opens a node's actions menu (the right-click menu) at a point. Null where the editor does
 * not offer it (read only, tests without the editor).
 */
export const OpenNodeMenuContext = createContext<((id: string, at: MenuPoint) => void) | null>(null)

export function useOpenNodeMenu(): ((id: string, at: MenuPoint) => void) | null {
  return useContext(OpenNodeMenuContext)
}

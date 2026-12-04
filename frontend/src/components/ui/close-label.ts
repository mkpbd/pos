import { createContext, useContext } from 'react'

/**
 * The screen-reader text of the dialog / sheet X button (BN3a). These components are shared with
 * the storefront, which keeps the default; the admin app provides its translated "Close".
 */
export const CloseLabelContext = createContext('Close')

export function useCloseLabel(): string {
  return useContext(CloseLabelContext)
}

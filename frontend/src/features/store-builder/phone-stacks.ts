import { createContext, useContext } from 'react'
import type { DocumentContext } from '@/storefront/builder/types'

/*
 * RP: on phones a column without a phone width of its own takes the full row (the columns stack),
 * except in the header, whose phone layout keeps its row (logo, menu and cart side by side). The
 * editor provides this from the open document's context; the inspector and the width maths read it.
 */

export const phoneStacksIn = (context: DocumentContext | undefined): boolean => context !== 'header'

const PhoneStacksCtx = createContext(true)

export const PhoneStacksProvider = PhoneStacksCtx.Provider

/** Whether columns without a phone width stack on phones in the open document. */
export function usePhoneStacks(): boolean {
  return useContext(PhoneStacksCtx)
}

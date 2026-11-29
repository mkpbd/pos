import { createContext } from 'react'
import { PRODUCT_ELEMENT_TYPES } from '../registry'
import type { ProductPageElement } from '../types'

/** B22b: whether a type is one of the product page's own blocks (./product.tsx). */
export function isProductElementType(type: string): type is ProductPageElement['type'] {
  return (PRODUCT_ELEMENT_TYPES as readonly string[]).includes(type)
}

/**
 * B22b: the id of the title block drawn as the page's `h1` (the first `product_title` asking for
 * h1); the others draw an `h2`. undefined = no layout told (the canvas): every h1 title draws an h1.
 */
export const ProductTitleH1Ctx = createContext<string | null | undefined>(undefined)

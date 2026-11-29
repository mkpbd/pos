import { createContext, useContext, type RefObject } from 'react'
import type { BuyBox } from '../cart/buy-box'
import type { DetailSection } from '../catalog/product-details'
import type { useProductGallery } from '../catalog/use-variant-selection'
import type { Selection } from '../catalog/variant-selection'
import type { usePromotionPricing } from '../promotions/display'
import type { ProductDetail, ProductVariant } from '../types'

/*
 * B22b: the product page's state (ProductPageProvider, ./product-page-context.tsx), shared by the
 * classic page and the product blocks of a builder product layout.
 */

export type ProductPageValue = {
  product: ProductDetail
  variant: ProductVariant | null
  selection: Selection
  /** Choose an option value; the gallery follows the variant's photos. */
  choose: (optionName: string, value: string) => void
  gallery: ReturnType<typeof useProductGallery>
  promo: ReturnType<typeof usePromotionPricing>
  box: BuyBox
  /** The detail part shown (tabs) or asked for (`request` counts the asks: the rating link opens the reviews each time). */
  section: { id?: string; request: number }
  activateSection: (id: string) => void
  /** Show a detail part (the rating link: the reviews) and scroll to it. */
  openSection: (id: string) => void
  /** The quick-buy bar and "Frequently bought together" send the shopper to the first option still to choose. */
  chooseOptions: () => void
  /** The bar's "Notify me" for a sold-out variant: the back-in-stock form in the buy area. */
  notify: () => void
  pageRef: RefObject<HTMLElement | null>
  buyRef: RefObject<HTMLDivElement | null>
  summaryRef: RefObject<HTMLDivElement | null>
  /** Description, specifications, reviews and questions — the parts this product has. */
  sections: DetailSection[]
  /** The photo the quick-buy bar shows. */
  barImage: ProductDetail['images'][number] | null
}

export const ProductPageCtx = createContext<ProductPageValue | null>(null)

/** The product page around this node, or null (a product block placed outside a product page draws nothing). */
export function useProductPage(): ProductPageValue | null {
  return useContext(ProductPageCtx)
}


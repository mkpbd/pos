import { useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { useBuyBox } from '../cart/buy-box'
import type { DetailSection } from '../catalog/product-details'
import { detailSectionId } from '../catalog/product-layout'
import { useProductGallery, useVariantSelection } from '../catalog/use-variant-selection'
import { REDUCED_MOTION_QUERY, useMediaQuery } from '../components/use-media-query'
import { RichText } from '../components/rich-text'
import { useLocale } from '../i18n/locale'
import { usePromotionPricing } from '../promotions/display'
import { QUESTIONS_TAB_ID, questionsTabLabel, REVIEWS_SECTION_ID, REVIEWS_TAB_ID, reviewsTabLabel } from '../reviews/display'
import { ProductQuestions } from '../reviews/product-questions'
import { ProductReviews } from '../reviews/product-reviews'
import type { ProductDetail, ProductLayout } from '../types'
import { ProductPageCtx, type ProductPageValue } from './product-page-state'

/*
 * B22b: the product page's state, shared by the classic page (./product-page.tsx) and the product
 * blocks of a builder product layout (../builder/elements/product.tsx): the product, the chosen
 * variant (in the URL's `?variant=`), the gallery, the buy box and quantity, the detail part asked
 * for, the refs of the page, buy area and summary, and the page's actions.
 */

/**
 * `detailsMode`: how the classic page shows the details (the theme's) — the rating link scrolls to
 * the tabs, or to the part in the accordion / stacked layout. Absent (a builder layout, whose details
 * block has its own layout): the part when it is on the page, else the details.
 */
export function ProductPageProvider({ product, detailsMode, children }: { product: ProductDetail; detailsMode?: ProductLayout['details'] | null; children: ReactNode }) {
  const [params, setParams] = useSearchParams()
  const variantParam = params.get('variant')

  const { selection, variant, choose: pick } = useVariantSelection(product, variantParam, (next) => {
    setParams(
      (current) => {
        const updated = new URLSearchParams(current)
        if (next) updated.set('variant', next.id)
        else updated.delete('variant')
        return updated
      },
      { replace: true },
    )
  })
  // The variant from the URL shows its own image first; its colour's photos when it has them (P1a).
  const gallery = useProductGallery(product, selection, variant)
  const choose = (optionName: string, value: string) => {
    const next = pick(optionName, value)
    gallery.follow(next.variant, next.selection)
  }
  const promo = usePromotionPricing(product, variant)
  const box = useBuyBox(product, variant)
  const [section, setSection] = useState<{ id?: string; request: number }>({ request: 0 })
  const { t } = useLocale()
  const reducedMotion = useMediaQuery(REDUCED_MOTION_QUERY)
  const pageRef = useRef<HTMLElement>(null)
  const buyRef = useRef<HTMLDivElement>(null)
  const summaryRef = useRef<HTMLDivElement>(null)
  const behavior: ScrollBehavior = reducedMotion ? 'auto' : 'smooth'

  const openSection = (id: string) => {
    setSection((current) => ({ id, request: current.request + 1 }))
    const target = detailsMode
      ? detailsMode === 'tabs'
        ? document.getElementById(REVIEWS_SECTION_ID)
        : document.getElementById(detailSectionId(id))
      : (document.getElementById(detailSectionId(id)) ?? document.getElementById(REVIEWS_SECTION_ID))
    target?.scrollIntoView?.({ behavior, block: 'start' })
  }

  const chooseOptions = () => {
    const selector = pageRef.current?.querySelector<HTMLElement>('[data-testid="variant-selector"]')
    if (!selector) return buyRef.current?.scrollIntoView?.({ behavior, block: 'center' })
    const missing = Math.max(0, product.options.findIndex((option) => selection[option.name] === undefined))
    const group = selector.children[missing] ?? selector
    group.querySelector<HTMLElement>('input:not([disabled]), select')?.focus({ preventScroll: true })
    group.scrollIntoView?.({ behavior, block: 'center' })
  }

  const notify = () => {
    buyRef.current?.querySelector<HTMLElement>('[data-testid="notify-me"] button')?.focus({ preventScroll: true })
    buyRef.current?.scrollIntoView?.({ behavior, block: 'center' })
  }

  const sections: DetailSection[] = []
  if (product.description_html) sections.push({ id: 'description', label: t('catalog.product.description'), content: <RichText html={product.description_html} className="max-w-3xl" /> })
  if (product.specifications.length > 0) {
    sections.push({
      id: 'specifications',
      label: t('catalog.product.specifications'),
      content: (
        <table className="w-full max-w-2xl text-sm">
          <tbody>
            {product.specifications.map((spec, i) => (
              <tr key={`${spec.label}-${i}`} className="border-b last:border-b-0">
                <th scope="row" className="w-1/3 py-2.5 pr-4 text-left align-top font-semibold text-sf-heading">{spec.label}</th>
                <td className="py-2.5">{spec.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ),
    })
  }
  if (!product.preview_state) {
    sections.push({ id: REVIEWS_TAB_ID, label: reviewsTabLabel(product.rating, t), content: <ProductReviews slug={product.slug} /> })
    // P1b: only stores whose catalog reports questions (the count) have the questions & answers part.
    if (typeof product.questions_count === 'number') {
      sections.push({ id: QUESTIONS_TAB_ID, label: questionsTabLabel(product.questions_count, t), content: <ProductQuestions product={product} /> })
    }
  }

  const value: ProductPageValue = {
    product,
    variant,
    selection,
    choose,
    gallery,
    promo,
    box,
    section,
    activateSection: (id) => setSection((current) => ({ ...current, id })),
    openSection,
    chooseOptions,
    notify,
    pageRef,
    buyRef,
    summaryRef,
    sections,
    barImage: gallery.images[gallery.index] ?? product.images[0] ?? null,
  }

  return <ProductPageCtx value={value}>{children}</ProductPageCtx>
}

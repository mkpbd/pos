import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router'
import { CircleAlertIcon, ShoppingBagIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { primaryButtonClass, secondaryButtonClass, Spinner } from '../account/form-controls'
import { useStorefront } from '../api'
import { storeContext } from '../builder/templates/context'
import { CART_REQUIRED_PARTS, type CartPartType } from '../builder/templates/cart-parts'
import { templateHasElement, useTemplateEnabled } from '../builder/templates/enabled'
import type { StorePageRuntime } from '../builder/templates/runtime'
import { StoreTemplateView } from '../builder/templates/template-view'
import type { SummaryPosition } from '../builder/templates/types'
import type { RenderPageSection } from '../builder/types'
import { CheckoutSteps } from '../checkout/checkout-steps'
import { useLocale } from '../i18n/locale'
import { RecentlyViewed } from '../pages/product-page-parts'
import type { Cart } from '../types'
import { privatePage, useDocumentMeta } from '../use-document-meta'
import { useCartQuery } from './api'
import { CartLines, CartTotals } from './cart-lines'
import { CheckoutButton } from './checkout-button'
import { CouponBox } from './coupon-box'
import { FreeDeliveryProgress } from './free-delivery-progress'
import { displayQuantity } from './quantity'

/** B23c: how the cart's content is laid out (the store builder's cart template sets it; the standard page uses STANDARD_CART_LAYOUT). */
export type CartLayout = { summary: SummaryPosition; sticky: boolean; coupon: boolean; continueShopping: boolean }

const STANDARD_CART_LAYOUT: CartLayout = { summary: 'right', sticky: true, coupon: true, continueShopping: true }

/**
 * The cart as the server prices it right now. Lines that are no longer available or above the
 * stock stay listed and flagged (with a one-click fix); the totals leave them out. Discounts
 * and the coupon box sit with the totals. B23c: drawn from the published cart template when
 * there is one (its main part is CartBody); the meta stays private / noindex with the route.
 */
export function CartPage() {
  const { t } = useLocale()
  useDocumentMeta(privatePage(t('cart.page.title')))
  const template = useTemplateEnabled('cart')
  return template ? <CartTemplate /> : <StandardCartPage />
}

function CartTemplate() {
  const bootstrap = useStorefront()
  const { t } = useLocale()
  const runtime = useMemo<StorePageRuntime>(() => ({ context: { template: 'cart', store: storeContext(bootstrap) } }), [bootstrap])
  return <StoreTemplateView template="cart" runtime={runtime} fallback={<StandardCartPage />} heading={t('cart.page.heading')} requires={drawsCart} />
}

/** The design can show a cart: the whole of it, or (CP1) the products and the checkout button as parts. Else the standard page. */
const drawsCart = (sections: readonly RenderPageSection[]) =>
  templateHasElement(sections, 'cart_body') || CART_REQUIRED_PARTS.every((type) => templateHasElement(sections, type))

function StandardCartPage() {
  const { t } = useLocale()
  const cart = useCartQuery()
  return (
    <section className="mx-auto max-w-sf px-4 py-8 lg:py-12" data-testid="cart-page">
      {(cart.data?.items.length ?? 0) > 0 && <CheckoutSteps current="cart" />}
      <h1 tabIndex={-1} data-cart-heading className="text-3xl font-extrabold outline-none lg:text-4xl">{t('cart.page.heading')}</h1>
      <CartBody layout={STANDARD_CART_LAYOUT} />
    </section>
  )
}

/** Everything below the heading: the live cart with its loading, error and empty states. */
export function CartBody({ layout }: { layout: CartLayout }) {
  const { t } = useLocale()
  const cart = useCartQuery()
  const data = cart.data

  if (cart.error && !data) return <CartLoadFailed cart={cart} />
  if (!data) return <Spinner label={t('cart.page.loading')} />
  if (data.items.length === 0) return <EmptyCart />
  return <CartContent cart={data} layout={layout} />
}

/** The cart could not be loaded: say so, with a way to try again. */
export function CartLoadFailed({ cart }: { cart: { isFetching: boolean; refetch: () => unknown } }) {
  const { t } = useLocale()
  return (
    <div className="mt-6 rounded-sf-card border bg-sf-surface p-8 text-center">
      <p role="alert">{t('cart.page.loadFailed')}</p>
      <button type="button" className={`${primaryButtonClass} mt-4`} disabled={cart.isFetching} onClick={() => void cart.refetch()}>
        {t('common.tryAgain')}
      </button>
    </div>
  )
}

/** Nothing in the cart: the way to the shop. CP1: a design's own words, and what was looked at before on or off. */
export function EmptyCart({ text = '', button = '', recent = true }: { text?: string; button?: string; recent?: boolean }) {
  const { t } = useLocale()
  return (
    <>
      <div className="mt-6 flex flex-col items-center gap-4 rounded-sf-card border bg-sf-surface p-10 text-center">
        <ShoppingBagIcon aria-hidden className="size-14 text-sf-border" />
        <p className="text-lg font-semibold text-sf-heading">{text || t('cart.page.empty')}</p>
        <Link to="/shop" className={primaryButtonClass}>
          {button || t('cart.page.startShopping')}
        </Link>
      </div>
      {/* UX1: a way back to what the shopper looked at (nothing on a first visit). */}
      {recent && <RecentlyViewed currentSlug="" />}
    </>
  )
}

/** Lines that are sold out, gone or above the stock: said once above them. */
export function CartAttention({ cart }: { cart: Cart }) {
  const { t } = useLocale()
  if (!cart.items.some((line) => !line.purchasable || !line.in_stock || line.exceeds_stock)) return null
  return (
    <p role="status" className="mt-4 flex items-start gap-2 rounded-sf-card bg-sf-sale/10 px-4 py-3 text-sm font-medium text-sf-sale">
      <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
      {t('cart.page.attention')}
    </p>
  )
}

/** A cart with lines: the count, the attention note, the lines and the totals aside (the editor canvas draws its sample cart with it). */
export function CartContent({ cart, layout, marked = false }: { cart: Cart; layout: CartLayout; /** CP1: the editor canvas — a click on a piece tells which (`data-builder-item`), and the editor opens it as a part. */ marked?: boolean }) {
  const { t } = useLocale()
  const piece = (type: CartPartType, node: ReactNode) => (marked ? <div data-builder-item={type}>{node}</div> : node)
  return (
    <>
      <p className="mt-2 text-sm">{t('common.items', { count: Number(displayQuantity(cart.item_count)) })}</p>
      <CartAttention cart={cart} />
      <div className={cn('mt-6 grid items-start gap-6', layout.summary === 'left' ? 'lg:grid-cols-[22rem_1fr]' : 'lg:grid-cols-[1fr_22rem]')}>
        {piece('cart_items', <CartLines cart={cart} />)}
        <aside
          aria-labelledby="cart-summary-heading"
          className={cn('flex flex-col gap-4 rounded-sf-card border bg-sf-surface p-6', layout.sticky && 'lg:sticky lg:top-40', layout.summary === 'left' && 'lg:order-first')}
        >
          <h2 id="cart-summary-heading" className="text-xl font-bold">
            {t('cart.page.totalsHeading')}
          </h2>
          {piece('cart_progress', <FreeDeliveryProgress cart={cart} />)}
          {/* Hidden by the design only while no coupon is on the cart (one on it stays visible and removable). */}
          {(layout.coupon || cart.coupon) && piece('cart_coupon', <CouponBox cart={cart} />)}
          {piece('cart_totals', <CartTotals cart={cart} />)}
          {piece('cart_checkout', <CheckoutButton cart={cart} />)}
          {layout.continueShopping && (
            <Link to="/shop" className={secondaryButtonClass}>
              {t('cart.page.continueShopping')}
            </Link>
          )}
        </aside>
      </div>
    </>
  )
}

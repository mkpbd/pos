import { useId } from 'react'
import { Link } from 'react-router'
import { cn } from '@/lib/utils'
import { secondaryButtonClass, Spinner } from '../account/form-controls'
import { bool, isObject, str } from '../builder/elements/shared'
import { DraftPlaceholder } from '../builder/preview-mark'
import { usePage } from '../builder/render-context'
import { CART_PART_BOXES, CART_PART_TEXT_LIMITS, isCartPartType, type CartPartType } from '../builder/templates/cart-parts'
import { templateHasElement } from '../builder/templates/enabled'
import type { RenderElement } from '../builder/types'
import { oneOf } from '../builder/validate'
import { checkoutBoxClass } from '../checkout/checkout-look'
import { useLocale } from '../i18n/locale'
import type { Cart } from '../types'
import { useCartQuery } from './api'
import { CartLines, CartTotals } from './cart-lines'
import { CartAttention, CartLoadFailed, EmptyCart } from './cart-page'
import { CheckoutButton } from './checkout-button'
import { CouponBox } from './coupon-box'
import { FreeDeliveryProgress } from './free-delivery-progress'
import { displayQuantity } from './quantity'

/*
 * CP1: the cart page's parts, each drawn by the cart page's own pieces with the same cart the
 * standard page shows (one request shared by all of them). The products part carries the cart's
 * loading, error and empty states; the others draw nothing until there is something in the cart.
 */

const BOX_DEFAULT: Record<CartPartType, (typeof CART_PART_BOXES)[number]> = { cart_items: 'none', cart_progress: 'none', cart_coupon: 'filled', cart_totals: 'filled', cart_checkout: 'none' }

const own = (props: Record<string, unknown>, type: CartPartType, key: string) => str(props[key]).slice(0, CART_PART_TEXT_LIMITS[type][key]).trim()

/** A part with the shopper's own cart. */
export function LiveCartPart({ element }: { element: RenderElement }) {
  const { t } = useLocale()
  const cart = useCartQuery()
  const data = cart.data
  const type = element.type
  if (!isCartPartType(type)) return null
  const items = type === 'cart_items'
  const p: Record<string, unknown> = isObject(element.props) ? element.props : {}
  if (cart.error && !data) return items ? <div data-b={element.id}><CartLoadFailed cart={cart} /></div> : null
  if (!data) return items ? <div data-b={element.id}><Spinner label={t('cart.page.loading')} /></div> : null
  if (data.items.length === 0) {
    return items ? (
      <div data-b={element.id} data-testid="builder-cart-items">
        <EmptyCart text={own(p, type, 'empty_text')} button={own(p, type, 'empty_button')} recent={bool(p.show_recent, true)} />
      </div>
    ) : null
  }
  return <CartPartView element={element} cart={data} />
}

/** A part of a cart that holds something (the editor canvas draws its made-up cart with it). */
export function CartPartView({ element, cart }: { element: RenderElement; cart: Cart }) {
  const { t } = useLocale()
  const { page } = usePage()
  const headingId = useId()
  const type = element.type
  if (!isCartPartType(type)) return null
  const p: Record<string, unknown> = isObject(element.props) ? element.props : {}
  const box = oneOf(p.box, CART_PART_BOXES) ?? BOX_DEFAULT[type]
  const root = { 'data-b': element.id, 'data-testid': `builder-${type.replace('_', '-')}` }
  const boxed = cn('b-cart-part w-full gap-4', checkoutBoxClass({ sections: box }))

  switch (type) {
    case 'cart_items':
      return (
        <div {...root} className="b-cart-part w-full">
          {bool(p.show_count, true) && <p className="text-sm">{t('common.items', { count: Number(displayQuantity(cart.item_count)) })}</p>}
          <CartAttention cart={cart} />
          <div className="mt-4">
            <CartLines cart={cart} />
          </div>
        </div>
      )
    case 'cart_progress':
      // Nothing to say (no threshold, or delivery is free already): shoppers see nothing.
      if (!cart.free_delivery) return <DraftPlaceholder element={element} />
      return (
        <div {...root} className={boxed}>
          <FreeDeliveryProgress cart={cart} />
        </div>
      )
    case 'cart_coupon':
      return (
        <div {...root} className={boxed}>
          <CouponBox cart={cart} />
        </div>
      )
    case 'cart_totals': {
      const title = own(p, type, 'title') || t('cart.page.totalsHeading')
      const shown = bool(p.show_title, true)
      // A coupon on the cart can always be taken off: without a coupon box on the page it shows here.
      const couponHere = cart.coupon && !templateHasElement(page.sections, 'cart_coupon')
      return (
        <section {...root} aria-labelledby={headingId} className={boxed}>
          <h2 id={headingId} className={shown ? 'text-xl font-bold' : 'sr-only'}>
            {title}
          </h2>
          {couponHere && <CouponBox cart={cart} />}
          <CartTotals cart={cart} />
        </section>
      )
    }
    case 'cart_checkout':
      return (
        <div {...root} className={boxed}>
          <CheckoutButton cart={cart} label={own(p, type, 'label') || undefined} />
          {bool(p.show_continue, true) && (
            <Link to="/shop" className={secondaryButtonClass}>
              {own(p, type, 'continue_label') || t('cart.page.continueShopping')}
            </Link>
          )}
        </div>
      )
  }
}

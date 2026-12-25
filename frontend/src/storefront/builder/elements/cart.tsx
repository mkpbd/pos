import { lazy, Suspense } from 'react'
import { useStorefront } from '../../api'
import { useLocale } from '../../i18n/locale'
import { sampleCart } from '../templates/sample'
import type { RenderElement } from '../types'
import { useIsCanvas, useSampleNames } from './canvas-sample'

/*
 * CP1: the cart page's own parts (only in the cart template), drawn by the cart page's own pieces
 * (../../cart/cart-parts) from the shopper's cart as the server prices it — one cart request for
 * all of them, never from a payload. The editor canvas gives them its made-up cart (nothing
 * fetched). Each draws its root with `data-b={id}`.
 */

const LiveCartPart = lazy(() => import('../../cart/cart-parts').then((m) => ({ default: m.LiveCartPart })))
const CartPartView = lazy(() => import('../../cart/cart-parts').then((m) => ({ default: m.CartPartView })))

export function CartPartContent({ element }: { element: RenderElement }) {
  const canvas = useIsCanvas()
  const names = useSampleNames()
  const { store } = useStorefront()
  const { t } = useLocale()
  return (
    <Suspense
      fallback={
        <div data-b={element.id} role="status" className="min-h-12">
          <span className="sr-only">{t('content.loading')}</span>
        </div>
      }
    >
      {canvas ? (
        // A made-up cart a little short of free delivery, so the progress bar has something to show.
        <CartPartView element={element} cart={{ ...sampleCart(names, store.currency ?? null), free_delivery: { zones: [], free_over: '5000.00', remaining: '1960.00', percent: 61 } }} />
      ) : (
        <LiveCartPart element={element} />
      )}
    </Suspense>
  )
}

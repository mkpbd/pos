import { lazy, Suspense } from 'react'
import { useLocale } from '../../i18n/locale'
import type { RenderElement } from '../types'
import { useIsCanvas, useSampleNames } from './canvas-sample'

/*
 * CB1–CB3: the checkout's own parts and the store's own inputs (only in the checkout's template).
 * They draw the page's one checkout form (../../checkout/checkout-parts); the editor canvas gives
 * them a made-up checkout and nothing is fetched there. Each draws its root with `data-b={id}`.
 */

const CheckoutPart = lazy(() => import('../../checkout/checkout-parts').then((m) => ({ default: m.CheckoutPart })))
const CheckoutPartSample = lazy(() => import('../../checkout/checkout-parts').then((m) => ({ default: m.CheckoutPartSample })))

function SamplePart({ element }: { element: RenderElement }) {
  return <CheckoutPartSample element={element} names={useSampleNames()} />
}

export function CheckoutPartContent({ element }: { element: RenderElement }) {
  const canvas = useIsCanvas()
  const { t } = useLocale()
  return (
    <Suspense
      fallback={
        <div data-b={element.id} role="status" className="min-h-24">
          <span className="sr-only">{t('content.loading')}</span>
        </div>
      }
    >
      {canvas ? <SamplePart element={element} /> : <CheckoutPart element={element} />}
    </Suspense>
  )
}

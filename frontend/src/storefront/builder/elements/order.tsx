import { lazy, Suspense } from 'react'
import { useLocale } from '../../i18n/locale'
import { DraftPlaceholder } from '../preview-mark'
import { useStorePage } from '../templates/runtime'
import type { RenderElement } from '../types'
import { useIsCanvas } from './canvas-sample'

/*
 * OP1: the order page's own parts (only in the order template), drawn by the order page's own
 * pieces (../../orders/order-parts, split off as that page is) from the order the route loaded
 * with the guest's token or the owner's session — never from a payload. The editor canvas gives
 * them its masked sample order. Each draws its root with `data-b={id}`.
 */

const OrderPart = lazy(() => import('../../orders/order-parts').then((m) => ({ default: m.OrderPart })))

export function OrderPartContent({ element }: { element: RenderElement }) {
  const runtime = useStorePage()
  const canvas = useIsCanvas()
  const { t } = useLocale()
  const sample = runtime?.sample?.order
  const loaded = canvas ? (sample ? { order: sample, thankYou: true, accountLink: true } : null) : (runtime?.order ?? null)
  if (!loaded) {
    return canvas ? (
      <div data-b={element.id} className="min-h-24 rounded-sf-card border-2 border-dashed border-sf-border p-4 text-sm text-sf-text" data-testid="template-outline">
        {t('content.builder.template.noSample')}
      </div>
    ) : (
      <DraftPlaceholder element={element} />
    )
  }
  return (
    <Suspense
      fallback={
        <div data-b={element.id} role="status" className="min-h-24">
          <span className="sr-only">{t('content.loading')}</span>
        </div>
      }
    >
      <OrderPart element={element} loaded={loaded} sample={canvas} />
    </Suspense>
  )
}

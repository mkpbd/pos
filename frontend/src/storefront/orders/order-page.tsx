import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { CircleCheckIcon, PackageSearchIcon } from 'lucide-react'
import { ApiError } from '@/lib/api/client'
import { useCustomer } from '../account/api'
import { useStorefront } from '../api'
import { orderContext, storeContext } from '../builder/templates/context'
import type { StorePageRuntime } from '../builder/templates/runtime'
import { templateHasElement, useTemplateEnabled } from '../builder/templates/enabled'
import { StoreTemplateView } from '../builder/templates/template-view'
import type { RenderPageSection } from '../builder/types'
import { Spinner, primaryButtonClass, secondaryButtonClass } from '../account/form-controls'
import { loginPathFor } from '../account/safe-next'
import { useOrderQuery } from '../checkout/api'
import { formatDateTime } from '../checkout/delivery'
import { readOrderToken, rememberOrderToken } from '../checkout/order-token'
import { useLocale } from '../i18n/locale'
import { orderStatusLabel } from './returns-api'
import { rich } from '../i18n/rich'
import type { OrderView } from '../types'
import { privatePage, useDocumentMeta } from '../use-document-meta'
import { PaymentDueCard } from '../payments/payment-due-card'
import { trackPurchase } from '../tracking/payloads'
import { useTrackOnce } from '../tracking/use-track-once'
import { AwaitingConfirmationNote, OrderAddressCard, OrderDeliveryCard, OrderItemsCard, OrderPickupCard, OrderStatusBadge, OrderTimeline, OrderTotalsCard, PaymentInstructionsCard } from './order-view'
import { firstNameOf, OrderConfirmation } from './order-words'

/**
 * /order/:number — the confirmation page right after placing an order ("Thank you…") and the
 * order's status page afterwards. Guests open it with the access token (?token= from the
 * confirmation e-mail, or kept for this tab after placing the order): the token is moved into
 * sessionStorage and taken out of the address bar (a replace navigation, so it is not left in
 * the history or a shared link). A wrong or missing token is a 404, shown as "not found".
 */
export function OrderPage() {
  const { number = '' } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const urlToken = params.get('token')
  const placedState = (location.state as { placed?: boolean } | null)?.placed === true
  // The thank-you heading is for the first view only; a reload shows the status page.
  const [thankYou] = useState(placedState)
  const token = urlToken || readOrderToken(number)
  const order = useOrderQuery(number, token)
  const customer = useCustomer()
  const { t } = useLocale()
  const template = useTemplateEnabled('order')

  useEffect(() => {
    if (urlToken) rememberOrderToken(number, urlToken)
    if (urlToken !== null || placedState) {
      const search = new URLSearchParams(location.search)
      search.delete('token')
      const rest = search.toString()
      void navigate({ pathname: location.pathname, search: rest ? `?${rest}` : '', hash: location.hash }, { replace: true, state: null })
    }
  }, [urlToken, placedState, number, location.pathname, location.search, location.hash, navigate])

  const notFound = order.error instanceof ApiError && order.error.status === 404
  useDocumentMeta(privatePage(order.data ? (thankYou ? t('orders.page.thankYouTitle') : t('orders.title', { number: order.data.number })) : notFound ? t('orders.notFoundTitle') : null))
  // BD1c: the ad pixels' Purchase on the thank-you view (once per order in this tab).
  useTrackOnce(thankYou && order.data ? order.data.number : null, () => {
    if (order.data) trackPurchase(order.data)
  })

  // A signed-in customer's own order (opened without a guest token) is also in the account area.
  if (order.data) {
    const details = <OrderDetails order={order.data} thankYou={thankYou} accountLink={customer !== null && !token} />
    // B14: a published "Order / thank you" template draws the page around the same order (never cached: loaded here, client-side).
    return template ? <OrderTemplatePage order={order.data} thankYou={thankYou} accountLink={customer !== null && !token} fallback={details} /> : details
  }
  if (notFound) {
    return (
      <OrderMessage title={t('orders.page.notFoundHeading')}>
        <p>{t('orders.page.notFoundText')}</p>
        <div className="mt-4 flex flex-wrap justify-center gap-3">
          {!customer && (
            <Link to={loginPathFor(location.pathname)} className={primaryButtonClass}>
              {t('common.account.signIn')}
            </Link>
          )}
          <Link to="/shop" className={secondaryButtonClass}>
            {t('orders.continueShopping')}
          </Link>
        </div>
      </OrderMessage>
    )
  }
  if (order.error) {
    return (
      <OrderMessage title={t('orders.page.failedHeading')}>
        <p>{t('orders.checkConnection')}</p>
        <button type="button" className={`${primaryButtonClass} mt-4`} disabled={order.isFetching} onClick={() => void order.refetch()}>
          {t('common.tryAgain')}
        </button>
      </OrderMessage>
    )
  }
  return <Spinner label={t('orders.loading')} />
}

function OrderMessage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mx-auto max-w-xl px-4 py-16 text-center" data-testid="order-page">
      <PackageSearchIcon aria-hidden className="mx-auto mb-4 size-14 text-sf-border" />
      <h1 className="text-2xl font-extrabold lg:text-3xl">{title}</h1>
      <div className="mt-2 flex flex-col items-center">{children}</div>
    </section>
  )
}

function OrderTemplatePage({ order, thankYou, accountLink, fallback }: { order: OrderView; thankYou: boolean; accountLink: boolean; fallback: ReactNode }) {
  const bootstrap = useStorefront()
  const { t } = useLocale()
  const runtime = useMemo<StorePageRuntime>(
    () => ({
      context: { template: 'order', store: storeContext(bootstrap), order: orderContext(order, orderStatusLabel(t, order.status, order.status_label, order.fulfilment)) },
      order: { order, thankYou, accountLink },
    }),
    [bootstrap, order, thankYou, accountLink, t],
  )
  // OP1: a design without its "How to pay" (or whole summary) never takes away an order's payment details.
  const mustPay = Boolean(order.payment_due || order.payment_instructions)
  return <StoreTemplateView template="order" runtime={runtime} fallback={fallback} requires={mustPay ? drawsPayment : undefined} heading={thankYou ? t('orders.page.thankYouTitle') : t('orders.title', { number: order.number })} />
}

const drawsPayment = (sections: readonly RenderPageSection[]) => templateHasElement(sections, 'order_summary') || templateHasElement(sections, 'order_payment')

export type OrderSummaryShow = { timeline: boolean; items: boolean; address: boolean; delivery: boolean }

const SHOW_ALL: OrderSummaryShow = { timeline: true, items: true, address: true, delivery: true }

/**
 * The order's status page content. B14: also the store builder's order summary element (`show`
 * switches parts off; totals and payment details always show; `className` = its own container).
 */
export function OrderDetails({
  order,
  thankYou,
  accountLink,
  show = SHOW_ALL,
  className = 'mx-auto max-w-sf px-4 py-8 lg:py-12',
}: {
  order: OrderView
  thankYou: boolean
  accountLink: boolean
  show?: OrderSummaryShow
  className?: string
}) {
  const firstName = firstNameOf(order)
  const { t } = useLocale()
  const side = show.address || show.delivery

  return (
    <section className={className} data-testid="order-page">
      {/* OP1 `data-builder-item`, `item`: what a click on the store builder's canvas names (nothing on the store). */}
      <header className="flex flex-col gap-2" data-builder-item="order_heading">
        {thankYou ? (
          <>
            <p className="inline-flex items-center gap-2 font-semibold text-sf-highlight">
              <CircleCheckIcon aria-hidden className="size-5" />
              {t('orders.page.placed')}
            </p>
            <h1 className="text-3xl font-extrabold lg:text-4xl">{firstName ? t('orders.page.thankYouName', { name: firstName }) : t('orders.page.thankYou')}</h1>
            <p>
              <OrderConfirmation order={order} />
            </p>
          </>
        ) : (
          <h1 className="text-3xl font-extrabold lg:text-4xl">{rich(t('orders.title'), { number: <span data-testid="order-number">{order.number}</span> })}</h1>
        )}
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <OrderStatusBadge label={orderStatusLabel(t, order.status, order.status_label, order.fulfilment)} />
          <span>{rich(t('orders.placedAt'), { date: <time dateTime={order.placed_at}>{formatDateTime(order.placed_at)}</time> })}</span>
        </p>
        <AwaitingConfirmationNote status={order.status} className="self-start" />
        {accountLink && (
          <p className="text-sm">
            <Link to={`/account/orders/${encodeURIComponent(order.number)}`} className="font-semibold text-sf-link hover:underline" data-testid="account-order-link">
              {t('orders.page.trackInAccount')}
            </Link>
          </p>
        )}
      </header>

      {/* BD1c: a Send Money order (or a cash-on-delivery advance) shows the number to pay and the TrxID form instead. */}
      {order.payment_due ? <PaymentDueCard number={order.number} due={order.payment_due} access={{ kind: 'order' }} /> : <PaymentInstructionsCard order={order} />}

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_24rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {show.items && <OrderItemsCard item="order_items" lines={order.lines} currency={order.currency} />}
          {side && (
            <div className="grid gap-6 md:grid-cols-2">
              {show.address && (order.pickup_point ? <OrderPickupCard item="order_address" point={order.pickup_point} /> : <OrderAddressCard item="order_address" address={order.shipping_address} />)}
              {show.delivery && <OrderDeliveryCard item="order_delivery" order={order} />}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-6">
          <OrderTotalsCard item="order_totals" order={order} />
          {show.timeline && <OrderTimeline item="order_timeline" order={order} />}
          <Link to="/shop" className={secondaryButtonClass}>
            {t('orders.continueShopping')}
          </Link>
        </div>
      </div>
    </section>
  )
}

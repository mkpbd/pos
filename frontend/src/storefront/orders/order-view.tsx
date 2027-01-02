import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { BanknoteIcon, ExternalLinkIcon, PhoneCallIcon, StoreIcon } from 'lucide-react'
import { isZeroDecimal } from '@/lib/money'
import { cn } from '@/lib/utils'
import { displayQuantity } from '../cart/quantity'
import { ProductImage } from '../catalog/product-image'
import { etaLabel, formatDateTime } from '../checkout/delivery'
import { SummaryTotals } from '../checkout/summary-totals'
import { formatDate } from '../i18n/format'
import { useLocale } from '../i18n/locale'
import { orderStatusLabel } from './returns-api'
import { rich } from '../i18n/rich'
import type { Translate } from '../i18n/translate'
import { formatDiscount, formatPrice } from '../money'
import { paymentLine, paymentStateKey } from '../payments/manual-methods'
import type { PaymentTitle } from '../payments/payment-due-card'
import type { OrderView } from '../types'

/**
 * The building blocks of an order's page, shared by the confirmation/status page (/order/:number)
 * and the customer's order detail (/account/orders/:number).
 */

const orderCardClass = 'flex flex-col gap-3 rounded-sf-card bg-sf-surface p-5 md:p-6'
export const orderHeadingClass = 'font-heading text-xl font-bold text-sf-heading'

type Line = OrderView['lines'][number]

/** OP1: the card's name on the store builder's canvas (a click on it opens the summary into its parts there). */
type CardProps = { item?: string }

export function OrderStatusBadge({ label, className }: { label: string; className?: string }) {
  return (
    <span className={cn('rounded-full bg-sf-accent px-3 py-0.5 text-xs font-bold text-sf-accent-foreground', className)} data-testid="order-status">
      {label}
    </span>
  )
}

/** BD1b: the store holds the cash-on-delivery order until it has called the shopper. */
export function AwaitingConfirmationNote({ status, className, text }: { status: string; className?: string; text?: string }) {
  const { t } = useLocale()
  if (status !== 'pending_confirmation') return null
  return (
    <p role="note" className={cn('inline-flex items-center gap-2 rounded-lg bg-sf-canvas px-4 py-3 text-sm font-medium text-sf-heading', className)} data-testid="awaiting-confirmation">
      <PhoneCallIcon aria-hidden className="size-4 shrink-0" />
      {text || t('orders.page.willCall')}
    </p>
  )
}

/** Bank transfer details while the order waits for the money. */
export function PaymentInstructionsCard({ order, className, title }: { order: Pick<OrderView, 'payment_instructions' | 'total' | 'currency' | 'number' | 'expires_at'>; className?: string; title?: PaymentTitle }) {
  const { t } = useLocale()
  if (!order.payment_instructions) return null
  return (
    <section aria-labelledby="order-payment-instructions" className={cn('mt-6 flex flex-col gap-3 rounded-sf-card border-2 border-sf-primary bg-sf-surface p-5 md:p-6', className)} data-testid="payment-instructions">
      <h2 id="order-payment-instructions" className={title?.show === false ? 'sr-only' : cn(orderHeadingClass, 'flex items-center gap-2')}>
        <BanknoteIcon aria-hidden className="size-5" />
        {title?.text || t('orders.payment.title')}
      </h2>
      <p>
        {rich(t('orders.payment.transfer'), {
          amount: <strong className="text-sf-heading">{formatPrice(order.total, order.currency)}</strong>,
          number: <strong className="text-sf-heading">{order.number}</strong>,
        })}
      </p>
      <p className="rounded-lg bg-sf-canvas px-4 py-3 whitespace-pre-line text-sf-heading">{order.payment_instructions}</p>
      {order.expires_at && (
        <p className="text-sm" data-testid="payment-deadline">
          {rich(t('orders.payment.deadline'), {
            date: (
              <time dateTime={order.expires_at} className="font-semibold text-sf-heading">
                {formatDateTime(order.expires_at)}
              </time>
            ),
          })}
        </p>
      )}
    </section>
  )
}

/** The ordered items; `lineActions` adds controls under a line (e.g. "Write a review"). */
export function OrderItemsCard<L extends Line>({ item, ...lines }: { lines: L[]; currency: string | null; lineActions?: (line: L) => ReactNode } & CardProps) {
  const { t } = useLocale()
  return (
    <section aria-labelledby="order-items" className={orderCardClass} data-builder-item={item}>
      <h2 id="order-items" className={orderHeadingClass}>
        {t('orders.items.title')}
      </h2>
      <OrderLines {...lines} />
    </section>
  )
}

/** OP1: what a design may leave out of an ordered item; its name, discount and amount always show. */
type OrderLineShow = { image: boolean; variant: boolean; sku: boolean; quantity: boolean }
const WHOLE_LINE: OrderLineShow = { image: true, variant: true, sku: true, quantity: true }

export function OrderLines<L extends Line>({ lines, currency, lineActions, show = WHOLE_LINE }: { lines: L[]; currency: string | null; lineActions?: (line: L) => ReactNode; show?: OrderLineShow }) {
  const { t, formatNumber } = useLocale()
  const price = (amount: string) => formatPrice(amount, currency)
  return (
    <ul className="flex flex-col divide-y" aria-label={t('orders.items.listLabel')}>
      {lines.map((line, index) => (
        <li key={`${line.sku}-${index}`} className="flex gap-3 py-3" data-testid="order-line">
          {show.image && <ProductImage image={line.image_url ? { url: line.image_url, alt: null } : null} alt={line.product_name} className="w-16 shrink-0 self-start rounded-lg border" />}
          <div className="min-w-0 flex-1 text-sm">
            {line.product_url ? (
              <Link to={line.product_url} className="font-semibold text-sf-heading hover:text-sf-accent">
                {line.product_name}
              </Link>
            ) : (
              <span className="font-semibold text-sf-heading">{line.product_name}</span>
            )}
            {show.variant && line.variant_name && <p>{line.variant_name}</p>}
            {show.sku && <p className="text-xs">{t('orders.items.sku', { sku: line.sku })}</p>}
            {show.quantity && (
              <p className="text-xs">
                {formatNumber(displayQuantity(line.quantity))} × {price(line.unit_price)}
              </p>
            )}
            {!isZeroDecimal(line.discount_amount ?? '0') && (
              <p className="text-xs font-semibold text-sf-sale" data-testid="order-line-discount">
                {t('orders.items.discount', { amount: formatDiscount(line.discount_amount, currency) })}
              </p>
            )}
            {lineActions?.(line)}
          </div>
          <span className="shrink-0 text-sm font-semibold text-sf-heading">{price(line.line_total)}</span>
        </li>
      ))}
    </ul>
  )
}

export function OrderAddressCard({ address, item }: { address: OrderView['shipping_address'] } & CardProps) {
  const { t } = useLocale()
  if (!address) return null
  return (
    <section aria-labelledby="order-address" className={orderCardClass} data-builder-item={item}>
      <h2 id="order-address" className={orderHeadingClass}>
        {t('orders.address.title')}
      </h2>
      <address className="text-sm leading-relaxed not-italic">
        {address.recipient_name}
        <br />
        {address.address_line}
        <br />
        {[address.area, address.district].filter(Boolean).join(', ')}
        {address.postcode ? ` ${address.postcode}` : ''}
        <br />
        {address.division}
        <br />
        {address.phone}
      </address>
    </section>
  )
}

/** BD3: where a click & collect order is collected — the pickup point, its branch's address and phone, and the instructions. */
export function OrderPickupCard({ point, item }: { point: NonNullable<OrderView['pickup_point']> } & CardProps) {
  const { t } = useLocale()
  return (
    <section aria-labelledby="order-pickup" className={orderCardClass} data-builder-item={item} data-testid="order-pickup">
      <h2 id="order-pickup" className={cn(orderHeadingClass, 'flex items-center gap-2')}>
        <StoreIcon aria-hidden className="size-5" />
        {t('orders.pickup.title')}
      </h2>
      <PickupPointDetails point={point} />
    </section>
  )
}

export function PickupPointDetails({ point }: { point: NonNullable<OrderView['pickup_point']> }) {
  const { t } = useLocale()
  return (
    <div className="flex flex-col gap-3">
      <address className="text-sm leading-relaxed not-italic">
        <span className="font-semibold text-sf-heading">{point.name}</span>
        {point.branch.address && (
          <>
            <br />
            {point.branch.address}
          </>
        )}
        {point.branch.phone && (
          <>
            <br />
            {point.branch.phone}
          </>
        )}
      </address>
      {point.instructions && (
        <p className="text-sm">
          <span className="font-medium text-sf-heading">{t('orders.pickup.instructions')}:</span> {point.instructions}
        </p>
      )}
    </div>
  )
}

/** E10a: the courier's tracking page for the parcel, when the courier has one (null otherwise). */
type Tracking = { tracking_url?: string | null }

function safeTrackingUrl(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null
  } catch {
    return null
  }
}

/** "Track parcel" — opens the courier's tracking page in a new tab. */
export function TrackParcelLink({ url }: { url: string | null | undefined }) {
  const { t } = useLocale()
  const href = safeTrackingUrl(url)
  if (!href) return null
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-semibold text-sf-link underline-offset-4 hover:underline"
      data-testid="track-parcel"
    >
      {t('orders.track.link')} <ExternalLinkIcon aria-hidden className="size-3.5" />
      <span className="sr-only">{t('orders.track.newTab')}</span>
    </a>
  )
}

function paymentStateLabel(order: Pick<OrderView, 'payment_status' | 'payment_method' | 'on_account'>, t: Translate): string {
  // CT3: an order on account says when it must be paid: by a date once delivered, before that so many days after it.
  if (order.on_account && order.payment_status !== 'refunded') {
    if (order.on_account.due_date) return t('orders.onAccount.payBy', { date: formatDate(order.on_account.due_date) })
    return order.on_account.credit_days > 0 ? t('orders.onAccount.payWithin', { count: order.on_account.credit_days }) : t('orders.onAccount.payAtDelivery')
  }
  // BD1c: `partially_paid` (a cash-on-delivery order's advance is paid) reads "Partly paid".
  return t(paymentStateKey(order.payment_status, order.payment_method))
}

/** The rows of "Delivery and payment" this order has something for. */
export function orderDeliveryRows(order: (OrderView | Omit<OrderView, 'lines'>) & Tracking, t: Translate): { id: 'method' | 'courier' | 'payment' | 'contact'; label: string; value: ReactNode; testId?: string }[] {
  // BD3: a pickup order has no delivery time or courier.
  const pickup = order.fulfilment === 'pickup'
  const eta = pickup ? null : etaLabel(order.eta_min_days, order.eta_max_days, t)
  return [
    ...(pickup
      ? [{ id: 'method' as const, label: t('orders.delivery.pickup'), value: t('orders.delivery.pickupAt', { name: order.pickup_point?.name ?? order.shipping_method_name ?? '' }), testId: 'order-pickup-at' }]
      : order.shipping_method_name
        ? [{ id: 'method' as const, label: t('orders.delivery.delivery'), value: `${order.shipping_method_name}${eta ? ` ${t('orders.delivery.usually', { eta })}` : ''}` }]
        : []),
    ...(!pickup && order.courier_name
      ? [
          {
            id: 'courier' as const,
            label: t('orders.delivery.courier'),
            testId: 'order-courier',
            value: (
              <>
                {order.courier_name}
                {order.tracking_number ? t('orders.delivery.trackingNumber', { number: order.tracking_number }) : ''}
                {order.tracking_url && (
                  <>
                    {' '}
                    <TrackParcelLink url={order.tracking_url} />
                  </>
                )}
              </>
            ),
          },
        ]
      : []),
    { id: 'payment', label: t('orders.delivery.payment'), value: paymentLine(order.payment_method_label, paymentStateLabel(order, t), order), testId: 'order-payment' },
    { id: 'contact', label: t('orders.delivery.contact'), value: [order.contact.name, order.contact.phone, order.contact.email].filter(Boolean).join(' · ') },
  ]
}

/** `showCourier: false` when the timeline shows the courier and tracking number instead. */
export function OrderDeliveryCard({ order, showCourier = true, item }: { order: (OrderView | Omit<OrderView, 'lines'>) & Tracking; showCourier?: boolean } & CardProps) {
  const { t } = useLocale()
  return (
    <section aria-labelledby="order-delivery" className={orderCardClass} data-builder-item={item}>
      <h2 id="order-delivery" className={orderHeadingClass}>
        {t('orders.delivery.title')}
      </h2>
      <dl className="flex flex-col gap-2 text-sm">
        {orderDeliveryRows(order, t)
          .filter((row) => showCourier || row.id !== 'courier')
          .map((row) => (
            <div key={row.id}>
              <dt className="font-medium text-sf-heading">{row.label}</dt>
              <dd data-testid={row.testId}>{row.value}</dd>
            </div>
          ))}
      </dl>
    </section>
  )
}

export function OrderTotalsCard({ order, item }: { order: OrderView | Omit<OrderView, 'lines'> } & CardProps) {
  const { t } = useLocale()
  return (
    <section aria-labelledby="order-totals" className={orderCardClass} data-builder-item={item}>
      <h2 id="order-totals" className={orderHeadingClass}>
        {t('orders.totals.title')}
      </h2>
      <SummaryTotals amounts={order} currency={order.currency} />
    </section>
  )
}

/**
 * The status history, oldest first, the current status highlighted; `withTracking` adds the
 * courier and tracking number under it once the order is shipped.
 */
export function OrderTimeline({ order, withTracking = false, item }: { order: Pick<OrderView, 'history' | 'courier_name' | 'tracking_number'> & Tracking & { fulfilment?: string | null }; withTracking?: boolean } & CardProps) {
  const { t } = useLocale()
  if (order.history.length === 0) return null
  return (
    <section aria-labelledby="order-history" className={orderCardClass} data-builder-item={item}>
      <h2 id="order-history" className={orderHeadingClass}>
        {t('orders.timeline.title')}
      </h2>
      <OrderSteps order={order} />
      {withTracking && order.courier_name && (
        <p className="text-sm" data-testid="order-tracking">
          {rich(t('orders.timeline.shippedWith'), { courier: <strong className="text-sf-heading">{order.courier_name}</strong> })}
          {order.tracking_number ? (
            <>
              {' '}
              {rich(t('orders.timeline.trackingNumber'), { number: <strong className="text-sf-heading">{order.tracking_number}</strong> })}
            </>
          ) : null}
          {order.tracking_url && (
            <>
              {' '}
              <TrackParcelLink url={order.tracking_url} />
            </>
          )}
        </p>
      )}
    </section>
  )
}

/** The steps of the status history, the current one marked. */
export function OrderSteps({ order, dates = true, newestFirst = false }: { order: Pick<OrderView, 'history'> & { fulfilment?: string | null }; dates?: boolean; newestFirst?: boolean }) {
  const { t } = useLocale()
  const steps = order.history.map((entry, index) => ({ entry, current: index === order.history.length - 1 }))
  if (newestFirst) steps.reverse()
  return (
    <ol className="flex flex-col gap-3 border-l-2 border-sf-border pl-4" data-testid="order-history">
      {steps.map(({ entry, current }, index) => (
        <li key={`${entry.status}-${entry.at}-${index}`} className="relative text-sm" aria-current={current ? 'step' : undefined}>
          <span aria-hidden className={cn('absolute top-1.5 -left-[1.4rem] size-2.5 rounded-full', current ? 'bg-sf-accent' : 'bg-sf-border')} />
          <span className="block font-semibold text-sf-heading">{orderStatusLabel(t, entry.status, entry.label, order.fulfilment)}</span>
          {dates && (
            <time dateTime={entry.at} className="text-xs">
              {formatDateTime(entry.at)}
            </time>
          )}
        </li>
      ))}
    </ol>
  )
}

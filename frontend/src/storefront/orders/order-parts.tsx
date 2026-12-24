import { useId, type ReactNode } from 'react'
import { Link } from 'react-router'
import { CircleCheckIcon, StoreIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { accentStyle } from '../builder/elements/accent'
import { ALIGN_ITEMS, bool, isObject, JUSTIFY, str } from '../builder/elements/shared'
import { ORDER_PART_ENUMS, ORDER_PART_TEXT, isStandardOrderField, readOrderFields, type OrderFieldId, type OrderPartField, type OrderPartType } from '../builder/templates/order-parts'
import type { RenderElement } from '../builder/types'
import { oneOf } from '../builder/validate'
import { formatDateTime } from '../checkout/delivery'
import { checkoutBoxClass } from '../checkout/checkout-look'
import { SummaryTotals } from '../checkout/summary-totals'
import { useLocale } from '../i18n/locale'
import { rich } from '../i18n/rich'
import { formatPrice } from '../money'
import { PaymentDueCard } from '../payments/payment-due-card'
import type { OrderView } from '../types'
import { AwaitingConfirmationNote, OrderLines, OrderStatusBadge, OrderSteps, PaymentInstructionsCard, PickupPointDetails, orderDeliveryRows, orderHeadingClass } from './order-view'
import { firstNameOf, OrderConfirmation } from './order-words'
import { orderStatusLabel } from './returns-api'

/*
 * OP1: the order page's own parts, each placed on its own by a design. A part draws the shopper's
 * own order with the same pieces as the standard page (./order-view); the design only chooses its
 * box, words, order and what to leave out. An entry this order has nothing for (no courier yet, no
 * postcode) is not drawn, and neither is a part left with none — the editor canvas (`sample`) shows
 * them all.
 */

export type LoadedOrder = { order: OrderView; thankYou: boolean; accountLink: boolean }

/** A design's own words with the order's {name}, {number}, {total} and {date} filled in. */
function fillWords(text: string, order: OrderView): string {
  const values: Record<string, string> = {
    name: firstNameOf(order),
    number: order.number,
    total: formatPrice(order.total, order.currency),
    date: formatDateTime(order.placed_at),
  }
  return text.replace(/\{(name|number|total|date)\}/g, (_, key: string) => values[key]!)
}

/** The payment cards without the box of their own: the part's box is around them. */
const BARE = 'mt-0 rounded-none border-0 bg-transparent p-0 md:p-0'

type EntryProps = { type: OrderPartType; field: OrderPartField; p: Record<string, unknown>; loaded: LoadedOrder; sample: boolean }

/** One standard entry of a part, or null when this order has nothing for it. */
function useEntry(): (props: EntryProps) => ReactNode {
  const { t } = useLocale()
  return ({ type, field, p, loaded, sample }) => {
    const { order, thankYou } = loaded
    const own = fillWords(field.label, order).trim()
    const title = str(p.title).slice(0, ORDER_PART_TEXT.title).trim()
    switch (field.id as OrderFieldId) {
      case 'placed':
        return thankYou ? (
          <span className="inline-flex items-center gap-2 font-semibold text-sf-highlight">
            <CircleCheckIcon aria-hidden className="size-5 shrink-0" />
            {own || t('orders.page.placed')}
          </span>
        ) : null
      case 'title': {
        const later = fillWords(str(p.later_title).slice(0, ORDER_PART_TEXT.later_title), order).trim()
        const name = firstNameOf(order)
        return (
          <h1 className="text-3xl font-extrabold lg:text-4xl">
            {thankYou ? own || (name ? t('orders.page.thankYouName', { name }) : t('orders.page.thankYou')) : later || rich(t('orders.title'), { number: <span data-testid="order-number">{order.number}</span> })}
          </h1>
        )
      }
      case 'text':
        return thankYou ? <p className="whitespace-pre-line">{own || <OrderConfirmation order={order} />}</p> : null
      case 'status':
        return <OrderStatusBadge label={orderStatusLabel(t, order.status, order.status_label, order.fulfilment)} />
      case 'date':
        return <span className="text-sm">{own || rich(t('orders.placedAt'), { date: <time dateTime={order.placed_at}>{formatDateTime(order.placed_at)}</time> })}</span>
      case 'call':
        // On the canvas always, so it can be reworded; shoppers see it while the store still has to call them.
        return sample || order.status === 'pending_confirmation' ? <AwaitingConfirmationNote status="pending_confirmation" text={own} /> : null
      case 'account':
        return sample || loaded.accountLink ? (
          <Link to={`/account/orders/${encodeURIComponent(order.number)}`} className="text-sm font-semibold text-sf-link hover:underline" data-testid="account-order-link">
            {own || t('orders.page.trackInAccount')}
          </Link>
        ) : null
      case 'pay': {
        const heading = { text: title, show: bool(p.show_title, true) }
        if (order.payment_due) return <PaymentDueCard number={order.number} due={order.payment_due} access={{ kind: 'order' }} className={BARE} title={heading} />
        const shown = order.payment_instructions || !sample ? order : { ...order, payment_instructions: t('content.builder.order.samplePay') }
        return shown.payment_instructions ? <PaymentInstructionsCard order={shown} className={BARE} title={heading} /> : null
      }
      case 'items':
        return (
          <OrderLines
            lines={order.lines}
            currency={order.currency}
            show={{ image: bool(p.show_image, true), variant: bool(p.show_variant, true), sku: bool(p.show_sku, true), quantity: bool(p.show_quantity, true) }}
          />
        )
      case 'totals': {
        const label = (key: string) => str(p[key]).slice(0, ORDER_PART_TEXT.total_label).trim()
        return <SummaryTotals amounts={order} currency={order.currency} labels={{ subtotal: label('subtotal_label'), tax: label('tax_label'), delivery: label('delivery_label'), total: label('total_label') }} />
      }
      case 'steps':
        return order.history.length > 0 ? <OrderSteps order={order} dates={bool(p.show_dates, true)} newestFirst={bool(p.newest_first, false)} /> : null
      case 'method':
      case 'courier':
      case 'payment':
      case 'contact': {
        const row = orderDeliveryRows(order, t).find((entry) => entry.id === field.id && type === 'order_delivery')
        return row ? (
          <dl className="text-sm">
            <dt className="font-medium text-sf-heading">{own || row.label}</dt>
            <dd data-testid={row.testId}>{row.value}</dd>
          </dl>
        ) : null
      }
      default: {
        const line = addressLine(order.shipping_address, field.id)
        return line ? (
          <span className="block text-sm leading-relaxed">
            {own && <span className="font-medium text-sf-heading">{own} </span>}
            {line}
          </span>
        ) : null
      }
    }
  }
}

function addressLine(address: OrderView['shipping_address'], id: string): string {
  if (!address) return ''
  switch (id) {
    case 'name':
      return address.recipient_name
    case 'address_line':
      return address.address_line
    case 'area':
      return `${[address.area, address.district].filter(Boolean).join(', ')}${address.postcode ? ` ${address.postcode}` : ''}`
    case 'division':
      return address.division ?? ''
    case 'phone':
      return address.phone
    default:
      return ''
  }
}

/** Between a part's entries, as on the standard page (the others: 3). */
const GAPS: Partial<Record<OrderPartType, string>> = { order_heading: 'gap-y-2', order_address: 'gap-0 [&>h2]:mb-3', order_delivery: 'gap-2 [&>h2]:mb-1' }

/** The part's heading when the design has no words of its own for it. */
const HEADINGS = {
  order_items: 'orders.items.title',
  order_totals: 'orders.totals.title',
  order_address: 'orders.address.title',
  order_delivery: 'orders.delivery.title',
  order_timeline: 'orders.timeline.title',
} as const

export function OrderPart({ element, loaded, sample = false }: { element: RenderElement; loaded: LoadedOrder; sample?: boolean }) {
  const { t } = useLocale()
  const headingId = useId()
  const entry = useEntry()
  const type = element.type as OrderPartType
  const p: Record<string, unknown> = isObject(element.props) ? element.props : {}
  const { order } = loaded
  const fields = readOrderFields(type, p.fields)
  const box = oneOf(p.box, ORDER_PART_ENUMS.box) ?? (type === 'order_heading' ? 'none' : 'filled')
  const align = type === 'order_heading' ? (oneOf(p.align, ORDER_PART_ENUMS.align) ?? 'left') : 'left'
  const pickup = type === 'order_address' ? order.pickup_point : null

  // An order the shopper collects: the pickup point stands where the address lines do, whichever of those are left out.
  const firstLine = fields.find((field) => isStandardOrderField(type, field.id))?.id
  const drawn = fields.map((field) => {
    const standard = isStandardOrderField(type, field.id)
    let node: ReactNode = null
    if (!standard) node = <p className="text-sm whitespace-pre-line">{fillWords(field.label, order)}</p>
    else if (pickup) node = field.id === firstLine ? <PickupPointDetails point={pickup} /> : null
    else if (!field.hidden) node = entry({ type, field, p, loaded, sample })
    return { id: field.id, standard, asked: standard && (!field.hidden || pickup !== null), node }
  })
  // Nothing of this order to show (nothing to pay, no steps yet): the part does not show, own lines and all.
  if (!sample && (drawn.every((item) => item.node === null) || (drawn.some((item) => item.asked) && !drawn.some((item) => item.standard && item.node !== null)))) return null

  const heading = type === 'order_heading' || type === 'order_payment' ? null : HEADINGS[type]
  const title = pickup ? str(p.pickup_title).slice(0, ORDER_PART_TEXT.title).trim() || t('orders.pickup.title') : str(p.title).slice(0, ORDER_PART_TEXT.title).trim() || (heading && t(heading))
  const Root = heading ? 'section' : 'div'
  return (
    <Root
      data-b={element.id}
      aria-labelledby={heading ? headingId : undefined}
      className={cn(
        'b-order-part w-full gap-3',
        checkoutBoxClass({ sections: box }),
        // As the standard page's cards: no frame, and how to pay stands out.
        box === 'filled' && (type === 'order_payment' ? 'border-2 border-sf-primary' : 'border-0'),
        GAPS[type],
        type === 'order_heading' && cn('flex-row flex-wrap items-center', ALIGN_ITEMS[align], JUSTIFY[align], 'items-center'),
        sample && 'b-picks',
      )}
      style={type === 'order_timeline' ? accentStyle(p.accent_color) : undefined}
      data-testid={`builder-${type.replace('_', '-')}`}
    >
      {heading && (
        <h2 id={headingId} className={bool(p.show_title, true) ? cn(orderHeadingClass, pickup && 'flex items-center gap-2') : 'sr-only'}>
          {pickup && <StoreIcon aria-hidden className="size-5" />}
          {title}
        </h2>
      )}
      {drawn.map(
        (item) =>
          item.node !== null && (
            <div key={item.id} data-builder-item={item.id} className={type === 'order_heading' && (item.id === 'status' || item.id === 'date') ? 'flex' : 'w-full'}>
              {item.node}
            </div>
          ),
      )}
      {sample && drawn.every((item) => item.node === null) && (
        <p role="note" className="rounded-sf-card border border-dashed border-sf-border px-4 py-3 text-sm">
          {t('content.builder.order.empty')}
        </p>
      )}
    </Root>
  )
}

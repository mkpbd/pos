import { useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { ArrowLeftIcon, BanIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, ClipboardListIcon, CopyIcon, MessageCircleIcon, PhoneIcon, HandCoinsIcon, PackageCheckIcon, StoreIcon, PackageIcon, PencilIcon, PhoneCallIcon, PrinterIcon, Trash2Icon, TruckIcon, Undo2Icon, UserCheckIcon, type LucideIcon } from 'lucide-react'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { copyText } from '@/features/marketing/clipboard'
import { useAddOrderNoteMutation, useWebOrderQuery, WEB_ORDER_ACTIONS, type WebOrder, type WebOrderAction } from '@/features/web-orders/api'
import { DeliveryHistoryCard } from '@/features/web-orders/components/delivery-history-card'
import { OrderActionDialog } from '@/features/web-orders/components/order-action-dialog'
import { DeleteOrderDialog } from '@/features/web-orders/components/order-changes'
import { OrderEditsCard } from '@/features/web-orders/components/order-edits-card'
import { OrderProgress } from '@/features/web-orders/components/order-progress'
import { staffSourceLabel } from '@/features/web-orders/order-entry'
import { ShipmentCard } from '@/features/web-orders/components/shipment-card'
import { PaymentClaimsCard } from '@/features/web-orders/components/payment-claims-card'
import { Kbd } from '@/features/web-orders/components/kbd'
import { StaffNotesCard } from '@/features/web-orders/components/staff-notes-card'
import { addressText, orderSummaryText, STEP_KEYS, stepForKey, usePageShortcuts, whatsappNumber } from '@/features/web-orders/order-shortcuts'
import { hasSendMoneyPayment, remainingAfterAdvance } from '@/features/web-orders/payment-claims'
import { OrderReturnsCard } from '@/features/web-returns/components/order-returns-card'
import { useI18n, useT } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'
import {
  actionLabel,
  attributionSourceLabel,
  customerCancellation,
  etaLabel,
  formatDateTime,
  historyActor,
  historyLabel,
  isCustomerCancellation,
  orderSourceLabel,
  orderPaymentBadge,
  paymentMethodLabel,
  paymentRecorder,
  printPath,
  promotionKindLabel,
  recordedMethodLabel,
  serverLabel,
  statusBadge,
  onAccountTerms,
} from '@/features/web-orders/orders'
import { addDecimal, isZeroDecimal, trimDecimal } from '@/lib/money'
import { cn } from '@/lib/utils'

export { WebOrdersPage } from '@/features/web-orders/pages/web-orders-board'

// ── Detail ───────────────────────────────────────────────────────────────────

const ACTION_ICONS: Record<WebOrderAction, LucideIcon> = {
  confirm: PhoneCallIcon,
  confirm_payment: CheckIcon,
  process: PackageIcon,
  ship: TruckIcon,
  ready: StoreIcon,
  deliver: PackageCheckIcon,
  deliver_direct: UserCheckIcon,
  record_cod_payment: HandCoinsIcon,
  back_to_pending: Undo2Icon,
  cancel: BanIcon,
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium break-words">{children}</dd>
    </div>
  )
}

function CopyButton({ text, label, done }: { text: string; label: string; done: string }) {
  return (
    <Button type="button" variant="ghost" size="icon-xs" className="ml-1 align-middle text-muted-foreground" aria-label={label} title={label} onClick={() => void copyText(text, done)}><CopyIcon /></Button>
  )
}

/** A discount in the totals: the promotion's name, its kind and the amount taken off. */
function DiscountRow({ label, detail, amount }: { label: string; detail?: string; amount: string }) {
  const { money } = useI18n()
  return (
    <>
      <dt className="text-muted-foreground">
        {label}
        {detail && <span className="block text-xs">{detail}</span>}
      </dt>
      <dd className="text-right font-mono text-success-soft-foreground">−{money(amount)}</dd>
    </>
  )
}

function PaymentCard({ order, timeZone }: { order: WebOrder; timeZone: string | undefined }) {
  const { t, money, date } = useI18n()
  const canRemit = useCan()('web_orders.remit')
  const payment = orderPaymentBadge(order)
  const canCustomer = useCan()('customers.view')
  const awaitingTransfer = order.payment_method === 'bank_transfer' && order.status === 'pending_payment'

  return (
    <Card>
      <CardHeader><CardTitle>{t('webOrders.col.payment')}</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{serverLabel(order.payment_method_label, paymentMethodLabel(order.payment_method))}</span>
          <Badge variant={payment.variant}>{payment.label}</Badge>
        </div>
        {awaitingTransfer && (
          <p className="rounded-md border border-warning/40 bg-warning/10 p-2" data-testid="awaiting-transfer">
            {t('webOrders.detail.awaitingTransfer')}
            {order.expires_at && <> {rich(t('webOrders.detail.autoCancel'), { date: <strong>{formatDateTime(order.expires_at, timeZone)}</strong> })}</>}
          </p>
        )}
        {order.on_account && (
          <div className="flex flex-col gap-1 rounded-md border bg-muted/40 p-2" data-testid="order-on-account">
            {/* Nothing of it is on the account any more once all of it was refunded. */}
            {!isZeroDecimal(order.on_account.amount) && <p>{t(order.status === 'delivered' ? 'webOrders.onAccount.owed' : 'webOrders.onAccount.willOwe', { amount: money(order.on_account.amount, order.currency) })} {onAccountTerms(order.on_account, (day) => date(day, { dateStyle: 'medium' }))}</p>}
            {order.credited_total && !isZeroDecimal(order.credited_total) && <p>{t('webOrders.onAccount.credited', { amount: money(order.credited_total, order.currency) })}</p>}
            <p className="text-muted-foreground">
              {t('webOrders.onAccount.collectHint')}
              {canCustomer && order.customer_id && <> <Link to={`/customers/${order.customer_id}`} className="text-foreground underline-offset-4 hover:underline">{t('webOrders.onAccount.openCustomer')}</Link></>}
            </p>
          </div>
        )}
        {order.payment_instructions && (
          <details>
            <summary className="cursor-pointer text-muted-foreground">{t('webOrders.detail.instructions')}</summary>
            <p className="mt-1 whitespace-pre-line">{order.payment_instructions}</p>
          </details>
        )}
        {order.cod_remittance && (
          <p data-testid="order-remittance">
            {rich(t('webOrders.detail.paidByRemittance'), {
              number: canRemit ? (
                <Link to={`/cod-remittances/${order.cod_remittance.id}`} state={{ back: `/web-orders/${order.id}` }} className="font-mono font-medium underline-offset-4 hover:underline">{order.cod_remittance.number}</Link>
              ) : (
                <span className="font-mono font-medium">{order.cod_remittance.number}</span>
              ),
            })}
          </p>
        )}
        {!isZeroDecimal(order.refunded_total) && (
          <p data-testid="order-refunded">{rich(t('webOrders.detail.refundedOnReturns'), { amount: <span className="font-mono font-medium">{money(order.refunded_total, order.currency)}</span> })}</p>
        )}
        {order.payments.length === 0 ? order.on_account ? null : (
          <p className="text-muted-foreground">{t('webOrders.detail.noPayment')}</p>
        ) : (
          <ul className="flex flex-col gap-2" aria-label={t('webOrders.detail.payments')}>
            {order.payments.map((p, i) => (
              <li key={i} className="flex justify-between gap-2 border-t pt-2">
                <span>
                  {p.direction === 'out' && `${t('webOrders.detail.refund')} · `}
                  {recordedMethodLabel(p.method, p.method_label)}
                  {p.reference && <span className="font-mono text-muted-foreground"> · {p.reference}</span>}
                  <span className="block text-xs text-muted-foreground">{formatDateTime(p.recorded_at, timeZone)} · {paymentRecorder(p)}</span>
                </span>
                <span className="font-mono" data-testid={p.direction === 'out' ? 'payment-refund' : undefined}>{p.direction === 'out' && '−'}{money(p.amount, order.currency)}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

/** Where the order came from (P2a): the page it was placed on, its campaign and the link tags. */
function OriginCard({ order }: { order: WebOrder }) {
  const t = useT()
  const canMarketing = useCan()('marketing.view')
  const a = order.attribution ?? null
  const placedOn = staffSourceLabel(order) ?? orderSourceLabel(order.source)
  const source = attributionSourceLabel(order)
  if (!placedOn && !order.campaign && !a) return null

  return (
    <Card>
      <CardHeader><CardTitle>{t('webOrders.origin.title')}</CardTitle></CardHeader>
      <CardContent>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2" data-testid="order-origin">
          {placedOn && <Field label={t('webOrders.origin.placedOn')}>{placedOn}</Field>}
          {order.created_by && <Field label={t('webOrders.origin.enteredBy')}>{order.created_by.name ?? t('webOrders.actor.staff')}</Field>}
          <Field label={t('webOrders.origin.campaign')}>
            {order.campaign ? (
              canMarketing ? <Link to={`/marketing/campaigns/${order.campaign.id}`} className="underline-offset-4 hover:underline">{order.campaign.name}</Link> : order.campaign.name
            ) : (
              <span className="font-normal text-muted-foreground">{t('webOrders.origin.noCampaign')}</span>
            )}
          </Field>
          {source && <Field label={t('webOrders.origin.sourceMedium')}>{source}</Field>}
          {a?.utm_content && <Field label={t('webOrders.origin.adOrPost')}>{a.utm_content}</Field>}
          {a?.short_link && <Field label={t('webOrders.origin.shortLink')}><span className="font-mono">/go/{a.short_link}</span></Field>}
          {a?.landing_path && <Field label={t('webOrders.origin.firstPage')}><span className="font-mono text-xs">{a.landing_path}</span></Field>}
          {a?.referrer_host && <Field label={t('webOrders.origin.referrer')}>{a.referrer_host}</Field>}
        </dl>
      </CardContent>
    </Card>
  )
}

export function WebOrderPage() {
  const { t, money } = useI18n()
  const { orderId } = useParams()
  const me = useAuth()
  const can = useCan()
  const timeZone = me.organization?.timezone
  const { data: order, error, isPending, refetch } = useWebOrderQuery(orderId)
  const [action, setAction] = useState<WebOrderAction | null>(null)
  const [deleting, setDeleting] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  const listState = location.state as { orderList?: string; orderIds?: string[] } | null
  // Back goes to the list as it was left: same tab, filters and page.
  const listPath = `/web-orders${listState?.orderList ?? ''}`
  // WO3: the orders of the list page this one was opened from, for previous / next.
  const listIds = listState?.orderIds ?? []
  const at = orderId ? listIds.indexOf(orderId) : -1
  const previousId = at > 0 ? (listIds[at - 1] ?? null) : null
  const nextId = at >= 0 && at < listIds.length - 1 ? (listIds[at + 1] ?? null) : null
  const goTo = (id: string | null) => {
    if (!id) return
    setAction(null)
    void navigate(`/web-orders/${id}`, { state: location.state })
  }
  const noteRef = useRef<HTMLTextAreaElement>(null)
  const addNote = useAddOrderNoteMutation()
  const canManage = can('web_orders.manage')
  const actions = order && canManage ? WEB_ORDER_ACTIONS.filter((a) => order.allowed_actions.includes(a)) : []
  const canEdit = !!order && order.allowed_actions.includes('edit') && can('web_orders.edit')

  // WO3: J / K previous and next order, the step keys open their step, E edits, N writes a note.
  usePageShortcuts((key, e) => {
    if (key === 'j') goTo(nextId)
    else if (key === 'k') goTo(previousId)
    else if (key === 'e' && canEdit && order) void navigate(`/web-orders/${order.id}/edit`, { state: location.state })
    else if (key === 'n' && noteRef.current) {
      e.preventDefault()
      noteRef.current.focus()
    } else {
      const step = stepForKey(key, actions)
      if (step) setAction(step)
    }
  })

  if (isPending) return <LoadingState rows={6} label={t('webOrders.detail.loading')} />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />

  const c = order.currency
  const status = statusBadge(order.status, order.fulfilment)
  // WO1: a clean cancelled order (test / fake) can be deleted for good.
  const canDelete = can('web_orders.manage') && order.allowed_actions.includes('delete')
  // BD3: collected at a pickup point — no address, courier or delivery time.
  const pickup = order.fulfilment === 'pickup'
  const address = order.shipping_address
  const eta = etaLabel(order.eta_min_days, order.eta_max_days)
  const lineDiscounts = order.lines.some((l) => !isZeroDecimal(l.discount_amount))
  const discountLines = (order.promotions ?? []).filter((p) => p.kind !== 'shipping')
  const shippingPromotion = (order.promotions ?? []).find((p) => p.kind === 'shipping')
  const shippingWaived = !isZeroDecimal(order.shipping_discount)
  const cancelledByCustomer = customerCancellation(order)
  const customerReason = cancelledByCustomer ? order.cancel_reason || cancelledByCustomer.note || null : null
  const whatsapp = whatsappNumber(order.contact.phone)
  const summary = () => orderSummaryText(order, t, money, {
    status: serverLabel(order.status_label, status.label),
    payment: serverLabel(order.payment_method_label, paymentMethodLabel(order.payment_method)),
    paymentStatus: orderPaymentBadge(order).label,
  })

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 md:gap-6">
      <div className="sticky top-topbar z-10 -mx-4 -mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-b bg-background/95 px-4 py-3 backdrop-blur md:-mt-6">
        <div className="flex min-w-0 items-center gap-2">
          <Button asChild variant="ghost" size="icon" aria-label={t('webOrders.detail.back')}><Link to={listPath}><ArrowLeftIcon /></Link></Button>
          <h1 className="font-mono text-xl font-semibold tracking-tight sm:text-2xl">{order.number}</h1>
          <Badge variant={status.variant}>{serverLabel(order.status_label, status.label)}</Badge>
          {at >= 0 && listIds.length > 1 && (
            <div className="ms-1 flex items-center gap-0.5 text-xs text-muted-foreground" role="group" aria-label={t('webOrders.nav.label')}>
              <Button variant="ghost" size="icon-sm" aria-label={t('webOrders.nav.previous')} title={`${t('webOrders.nav.previous')} (K)`} aria-keyshortcuts="k" disabled={!previousId} onClick={() => goTo(previousId)}><ChevronLeftIcon /></Button>
              <span className="tabular-nums" data-testid="order-position">{t('webOrders.nav.position', { at: at + 1, count: listIds.length })}</span>
              <Button variant="ghost" size="icon-sm" aria-label={t('webOrders.nav.next')} title={`${t('webOrders.nav.next')} (J)`} aria-keyshortcuts="j" disabled={!nextId} onClick={() => goTo(nextId)}><ChevronRightIcon /></Button>
            </div>
          )}
        </div>
        {(actions.length > 0 || canDelete) && (
          <div className="flex flex-wrap gap-2 max-sm:w-full sm:ml-auto" aria-label={t('webOrders.detail.actions')} role="group">
            {actions.map((a, i) => {
              const Icon = ACTION_ICONS[a]
              // One main button: the order's next step. Cancelling never is.
              const main = i === 0 && a !== 'cancel' && a !== 'back_to_pending'
              const key = STEP_KEYS[a]
              return (
                <Button key={a} variant={main ? 'default' : 'outline'} className={cn(main && 'max-sm:flex-1', a === 'cancel' && 'text-destructive hover:text-destructive')} aria-keyshortcuts={key} onClick={() => setAction(a)}>
                  <Icon data-icon="inline-start" /> <span className={cn(a === 'cancel' && actions.length > 1 && 'max-sm:sr-only')}>{actionLabel(a, order.fulfilment)}</span>
                  {key && <Kbd k={key} />}
                </Button>
              )
            })}
            {canDelete && (
              <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setDeleting(true)}>
                <Trash2Icon data-icon="inline-start" /> {t('webOrders.purge.button')}
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="-mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{t('webOrders.detail.placed', { date: formatDateTime(order.placed_at, timeZone) })}</p>
        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <Button asChild variant="outline" size="sm"><Link to={`/web-orders/${order.id}/edit`} state={location.state} aria-keyshortcuts="e"><PencilIcon data-icon="inline-start" /> {t('webOrders.detail.edit')}<Kbd k="e" /></Link></Button>
          )}
          <Button variant="outline" size="sm" onClick={() => void copyText(summary(), t('webOrders.contact.summaryCopied'))}><ClipboardListIcon data-icon="inline-start" /> {t('webOrders.contact.copySummary')}</Button>
          <div className="flex flex-wrap gap-2" aria-label={t('webOrders.detail.print')} role="group">
            <Button asChild variant="outline" size="sm"><Link to={printPath([order.id], 'packing_slip')}><PrinterIcon data-icon="inline-start" /> {t('webOrders.detail.packingSlip')}</Link></Button>
            <Button asChild variant="outline" size="sm"><Link to={printPath([order.id], 'invoice')}><PrinterIcon data-icon="inline-start" /> {t('webOrders.detail.invoice')}</Link></Button>
          </div>
        </div>
      </div>

      <OrderProgress order={order} timeZone={timeZone} />

      {cancelledByCustomer ? (
        <p role="note" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
          <span className="font-medium">{t('webOrders.history.cancelledByCustomer')}</span>
          {customerReason ? <>: {customerReason}</> : ` ${t('webOrders.detail.noReason')}`}
        </p>
      ) : (
        order.status === 'cancelled' &&
        order.cancel_reason && (
          <p role="note" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
            <span className="font-medium">{t('webOrders.detail.cancelled')}</span> {order.cancel_reason}
          </p>
        )
      )}

      {order.notes && (
        <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm"><span className="font-medium">{t('webOrders.totals.customerNote')}</span> {order.notes}</p>
      )}

      {/* CF1: what the shopper filled in for the store's own checkout fields. */}
      {(order.custom_fields?.length ?? 0) > 0 && (
        <section aria-label={t('webOrders.detail.customFields')} className="rounded-md border p-3 text-sm" data-testid="web-order-custom-fields">
          <h2 className="mb-2 font-medium">{t('webOrders.detail.customFields')}</h2>
          <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
            {order.custom_fields!.map((answer, i) => (
              <div key={i} className="contents">
                <dt className="text-muted-foreground">{answer.label}</dt>
                <dd className="break-words whitespace-pre-line">{answer.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {/* Phones read top to bottom: items, customer, then the rest; wide screens keep the customer at the side. */}
      <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr]">
        <div className="flex min-w-0 flex-col gap-4 md:gap-6">
          {hasSendMoneyPayment(order) && <PaymentClaimsCard order={order} timeZone={timeZone} canManage={canManage} />}
          <Card>
            <CardHeader><CardTitle>{t('webOrders.detail.items')}</CardTitle></CardHeader>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">{t('webOrders.col.item')}</TableHead>
                  <TableHead className="text-right">{t('webOrders.col.qty')}</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">{t('webOrders.col.price')}</TableHead>
                  {lineDiscounts && <TableHead className="text-right">{t('webOrders.col.discount')}</TableHead>}
                  <TableHead className="pr-5 text-right">{t('webOrders.col.amount')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {order.lines.map((l, i) => (
                  <TableRow key={i}>
                    <TableCell className="min-w-40 pl-5 whitespace-normal">
                      <div className="flex items-center gap-3">
                        {l.image_url ? (
                          <img src={l.image_url} alt="" className="size-10 shrink-0 rounded border object-cover" loading="lazy" />
                        ) : (
                          <div className="size-10 shrink-0 rounded border bg-muted" aria-hidden />
                        )}
                        <div>
                          <div className="font-medium">{l.variant_name ? `${l.product_name} — ${l.variant_name}` : l.product_name}</div>
                          {l.sku && <div className="font-mono text-xs text-muted-foreground">{l.sku}</div>}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-right">{trimDecimal(l.quantity)}</TableCell>
                    <TableCell className="hidden text-right font-mono sm:table-cell">{money(l.unit_price)}</TableCell>
                    {lineDiscounts && (
                      <TableCell className="text-right font-mono whitespace-nowrap" data-testid="line-discount">{isZeroDecimal(l.discount_amount) ? '—' : `−${money(l.discount_amount)}`}</TableCell>
                    )}
                    <TableCell className="pr-5 text-right font-mono">{money(l.line_total)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <CardContent>
              <div className="sm:ml-auto sm:max-w-xs">
                <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm" aria-label={t('webOrders.totals.label')}>
                  <dt className="text-muted-foreground">{t('webOrders.totals.subtotal')}</dt><dd className="text-right font-mono">{money(order.subtotal)}</dd>
                  {discountLines.map((p, i) => (
                    <DiscountRow key={i} label={p.name} detail={promotionKindLabel(p.kind)} amount={p.amount} />
                  ))}
                  {discountLines.length === 0 && !isZeroDecimal(order.discount_total) && <DiscountRow label={t('webOrders.totals.discounts')} amount={order.discount_total ?? '0'} />}
                  <dt className="text-muted-foreground">{order.prices_include_tax ? t('webOrders.totals.vatIncluded') : t('webOrders.totals.vat')}</dt><dd className="text-right font-mono">{money(order.tax_total)}</dd>
                  <dt className="text-muted-foreground">
                    {t('webOrders.totals.delivery')}
                    {shippingWaived && <span className="block text-xs">{shippingPromotion?.name ?? t('webOrders.promotion.shipping')} · {t('webOrders.totals.waived', { amount: money(order.shipping_discount) })}</span>}
                  </dt>
                  <dd className="text-right font-mono" data-testid="order-delivery">
                    {shippingWaived && <s className="mr-1 text-muted-foreground">{money(addDecimal(order.shipping_total, order.shipping_discount ?? '0', 2))}</s>}
                    {isZeroDecimal(order.shipping_total) ? t('webOrders.totals.free') : money(order.shipping_total)}
                  </dd>
                  {!isZeroDecimal(order.cod_fee) && <><dt className="text-muted-foreground">{t('webOrders.totals.codFee')}</dt><dd className="text-right font-mono">{money(order.cod_fee)}</dd></>}
                  <dt className="font-semibold">{t('webOrders.col.total')}</dt><dd className="text-right font-mono font-semibold" data-testid="order-total">{money(order.total, c)}</dd>
                  {!isZeroDecimal(order.advance_amount) && <><dt className="text-muted-foreground">{t('webOrders.totals.advance')}</dt><dd className="text-right font-mono" data-testid="order-advance">{money(order.advance_amount)}</dd></>}
                  {remainingAfterAdvance(order) && <><dt className="text-muted-foreground">{t('webOrders.totals.toCollect')}</dt><dd className="text-right font-mono" data-testid="order-cod-rest">{money(remainingAfterAdvance(order), c)}</dd></>}
                </dl>
                {order.coupon_code && (
                  <p className="mt-4 text-sm" data-testid="order-coupon"><span className="text-muted-foreground">{t('webOrders.totals.couponCode')}</span> <span className="font-mono font-medium">{order.coupon_code}</span></p>
                )}
                {!isZeroDecimal(order.discount_total) && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {shippingWaived
                      ? t('webOrders.totals.discountWithDelivery', { amount: money(order.discount_total, c), delivery: money(order.shipping_discount) })
                      : t('webOrders.totals.discount', { amount: money(order.discount_total, c) })}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
          {order.shipment && <ShipmentCard order={order} shipment={order.shipment} timeZone={timeZone} canManage={can('web_orders.manage')} />}
        </div>

        <div className="grid min-w-0 gap-4 md:grid-cols-2 md:gap-6 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:grid-cols-1">
          <Card>
            <CardHeader><CardTitle>{t('webOrders.col.customer')}</CardTitle></CardHeader>
            <CardContent>
              <dl className="flex flex-col gap-2 text-sm">
                <Field label={t('webOrders.detail.name')}>{order.contact.name}</Field>
                {order.contact.phone && (
                  <Field label={t('webOrders.detail.phone')}>
                    <a href={`tel:${order.contact.phone}`} className="text-primary underline-offset-4 hover:underline">{order.contact.phone}</a>
                    <CopyButton text={order.contact.phone} label={t('webOrders.detail.copyPhone')} done={t('webOrders.detail.phoneCopied')} />
                    {/* WO3: call or message the customer in one tap. */}
                    <span className="mt-1.5 flex flex-wrap gap-2 font-normal" data-testid="contact-buttons">
                      <Button asChild variant="outline" size="sm"><a href={`tel:${order.contact.phone}`}><PhoneIcon data-icon="inline-start" /> {t('webOrders.contact.call')}</a></Button>
                      {whatsapp && (
                        <Button asChild variant="outline" size="sm">
                          <a href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(t('webOrders.contact.whatsappText', { name: order.contact.name, number: order.number }))}`} target="_blank" rel="noopener noreferrer"><MessageCircleIcon data-icon="inline-start" /> {t('webOrders.contact.whatsapp')}</a>
                        </Button>
                      )}
                    </span>
                  </Field>
                )}
                {order.contact.email && <Field label={t('webOrders.detail.email')}><a href={`mailto:${order.contact.email}`} className="underline-offset-4 hover:underline">{order.contact.email}</a></Field>}
                <Field label={t('webOrders.detail.account')}>{order.customer ? `${order.customer.name}${order.customer.code ? ` (${order.customer.code})` : ''}` : order.source === 'staff' ? t('webOrders.detail.noCustomerRecord') : t('webOrders.detail.guest')}</Field>
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex items-center justify-between gap-2">
              <CardTitle>{t('webOrders.totals.delivery')}</CardTitle>
              {!pickup && address && <CopyButton text={addressText(address)} label={t('webOrders.detail.copyAddress')} done={t('webOrders.detail.addressCopied')} />}
            </CardHeader>
            <CardContent>
              <dl className="flex flex-col gap-2 text-sm">
                {pickup ? (
                  <Field label={t('webOrders.detail.pickupPoint')}>
                    <span data-testid="order-pickup-point">{order.pickup_point?.name ?? order.shipping_method_name ?? '—'}</span>
                    {order.pickup_point && (order.pickup_point.branch.address || order.pickup_point.branch.phone) && (
                      <span className="block font-normal text-muted-foreground">{[order.pickup_point.branch.address, order.pickup_point.branch.phone].filter(Boolean).join(' · ')}</span>
                    )}
                    {order.ready_at && <span className="block font-normal text-muted-foreground">{t('webOrders.detail.readyAt', { date: formatDateTime(order.ready_at, timeZone) })}</span>}
                  </Field>
                ) : address ? (
                  <Field label={t('webOrders.detail.address')}>
                    <address className="not-italic">
                      {address.recipient_name}{address.phone && ` · ${address.phone}`}
                      <br />
                      {address.address_line}
                      {address.area && <>, {address.area}</>}
                      <br />
                      {[address.district, address.division].filter(Boolean).join(', ')}
                      {address.postcode && ` ${address.postcode}`}
                    </address>
                  </Field>
                ) : (
                  <Field label={t('webOrders.detail.address')}>—</Field>
                )}
                {!pickup && <Field label={t('webOrders.detail.method')}>{order.shipping_method_name ?? '—'}{eta && <span className="font-normal text-muted-foreground"> · {eta}</span>}</Field>}
                {!order.shipment && (order.courier_name || order.tracking_number) && (
                  <Field label={t('webOrders.detail.courier')}>
                    {order.courier_name ?? '—'}
                    {order.tracking_number && <span className="block font-mono text-xs">{t('webOrders.detail.tracking', { number: order.tracking_number })}</span>}
                  </Field>
                )}
              </dl>
            </CardContent>
          </Card>
          <PaymentCard order={order} timeZone={timeZone} />
          {order.phone_report && <DeliveryHistoryCard report={order.phone_report} timeZone={timeZone} />}
        </div>

        <div className="flex min-w-0 flex-col gap-4 md:gap-6">
          <OrderReturnsCard order={order} timeZone={timeZone} />
          <StaffNotesCard subjectId={order.id} notes={order.staff_notes} add={addNote} timeZone={timeZone} canManage={canManage} noteRef={noteRef} />
          <Card>
            <CardHeader><CardTitle>{t('webOrders.history.title')}</CardTitle></CardHeader>
            <CardContent>
              <ol className="flex flex-col gap-3 border-l pl-4 text-sm" aria-label={t('webOrders.history.label')}>
                {order.history.map((h, i) => (
                  <li key={i} className="relative">
                    <span className="absolute top-1.5 -left-[1.3rem] size-2 rounded-full bg-primary" aria-hidden />
                    <div className="font-medium">{historyLabel(h)}</div>
                    <div className="text-xs text-muted-foreground">{formatDateTime(h.at, timeZone)} · {historyActor(h)}</div>
                    {h.note && <div className="text-xs">{isCustomerCancellation(h) ? t('webOrders.history.reason', { note: h.note }) : h.note}</div>}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
          <OrderEditsCard order={order} timeZone={timeZone} />
          <OriginCard order={order} />
        </div>
      </div>

      {(order.ip || order.user_agent) && (
        <p className="text-xs break-all text-muted-foreground">
          {t('webOrders.detail.placedFrom', { ip: order.ip ?? t('webOrders.detail.unknownAddress') })}{order.user_agent && ` · ${order.user_agent}`}
        </p>
      )}

      {action && <OrderActionDialog key={action} order={order} action={action} onClose={() => setAction(null)} />}
      <DeleteOrderDialog order={deleting ? order : null} onClose={() => setDeleting(false)} onDeleted={() => void navigate(listPath, { replace: true })} />
    </div>
  )
}

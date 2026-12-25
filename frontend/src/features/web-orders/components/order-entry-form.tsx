import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangleIcon, ArrowLeftIcon, Loader2Icon, Trash2Icon, UserIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { PageTitle } from '@/components/common/page-head'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { VariantPicker } from '@/components/common/variant-picker'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import { isRetryable, useIdempotencyKey } from '@/features/returns/api'
import { useDistrictsQuery, useDivisionsQuery, useShippingAreasQuery } from '@/features/shipping/api'
import { sortAreas } from '@/features/shipping/shipping'
import type { WebOrder, WebPaymentMethod } from '@/features/web-orders/api'
import { isSendMoneyCode } from '@/features/online-payments/gateway-form'
import { CustomerSearch } from '@/features/web-orders/components/customer-search'
import { PhoneHistoryStrip } from '@/features/web-orders/components/phone-history-strip'
import {
  changedPreview,
  channelLabel,
  createBodyFrom,
  deliveryFeeNote,
  editBodyFrom,
  effectivePaymentMethod,
  effectiveShippingMethod,
  lineIssue,
  NOTES_MAX,
  normalizedPhone,
  notEditableMessage,
  quoteInputFrom,
  REASON_MAX,
  submitErrorMessage,
  validateDraft,
  withContact,
  withCustomer,
  withLineAdded,
  type DraftErrors,
  type OrderDraft,
} from '@/features/web-orders/order-entry'
import {
  ORDER_CHANNELS,
  orderEntryKeys,
  useCreateStaffOrderMutation,
  useEditOrderMutation,
  useStaffQuoteQuery,
  type OrderChannel,
  type StaffQuote,
  type StaffQuoteInput,
} from '@/features/web-orders/order-entry-api'
import { etaLabel, paymentMethodLabel, promotionKindLabel, serverLabel } from '@/features/web-orders/orders'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { fieldErrorMap } from '@/lib/forms'
import { rich } from '@/lib/i18n/rich'
import { isZeroDecimal, trimDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'

/** Error keys shown next to a field; any other server error is listed above the submit button. */
const FIELD_KEYS = new Set([
  'customer_id', 'contact.name', 'contact.phone', 'contact.email', 'lines',
  'address.recipient_name', 'address.phone', 'address.division_id', 'address.district_id', 'address.area', 'address.area_id', 'address.address_line', 'address.postcode',
  'shipping_method_id', 'payment_method', 'channel', 'coupon_code', 'notes', 'reason',
])
const LINE_KEY = /^lines\.(\d+)\.(variant_id|quantity)$/

type Props = {
  mode: 'create' | 'edit'
  initial: OrderDraft
  /** The order being changed (edit only). */
  order?: WebOrder
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
    </Card>
  )
}

function ErrorText({ id, children }: { id?: string; children: ReactNode }) {
  return <p id={id} className="text-sm text-destructive">{children}</p>
}

/** One form for a new staff-entered order and for changing an unpaid order before it ships (BD1b). */
export function OrderEntryForm({ mode, initial, order }: Props) {
  const { t, money } = useI18n()
  const can = useCan()
  const navigate = useNavigate()
  // Carries the order list's filters through the form, so Back on the order still finds them.
  const location = useLocation()
  const queryClient = useQueryClient()
  const create = useCreateStaffOrderMutation()
  const edit = useEditOrderMutation()
  const idempotency = useIdempotencyKey()
  const divisions = useDivisionsQuery()
  const districts = useDistrictsQuery()

  const [draft, setDraft] = useState<OrderDraft>(initial)
  const [tried, setTried] = useState(false)
  const [serverErrors, setServerErrors] = useState<DraftErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [totalChanged, setTotalChanged] = useState<{ from: string; to: string } | null>(null)
  // UX-WO-01: an order typed during a call is not dropped by Back, Cancel or a link without a question.
  const [initialKey] = useState(() => JSON.stringify(initial))
  const dirty = JSON.stringify(draft) !== initialKey
  const leavingRef = useRef(false)

  const isEdit = mode === 'edit'
  const saving = create.isPending || edit.isPending

  // Live totals: the quote follows the draft after a short pause in typing.
  const [lastPayment, setLastPayment] = useState<WebPaymentMethod | ''>('')
  const quotePayment = isEdit ? (order?.payment_method ?? '') : draft.payment_method || lastPayment
  const quoteInput = quoteInputFrom(draft, { orderId: order?.id, paymentMethod: quotePayment })
  const inputKey = JSON.stringify(quoteInput)
  const debouncedKey = useDebouncedValue(inputKey, 400)
  const debouncedInput = useMemo(() => JSON.parse(debouncedKey) as StaffQuoteInput | null, [debouncedKey])
  const quoteQuery = useStaffQuoteQuery(debouncedInput)
  const quote = quoteInput ? quoteQuery.data : undefined
  const settled = quoteInput !== null && debouncedKey === inputKey && !!quoteQuery.data && !quoteQuery.isFetching && !quoteQuery.isPlaceholderData

  const shippingMethodId = effectiveShippingMethod(draft, quote)
  const paymentMethod: WebPaymentMethod | '' = isEdit ? (order?.payment_method ?? '') : effectivePaymentMethod(draft, quote)
  // A payment method the quote settled on by itself (the only one offered) is priced on the next quote.
  if (!isEdit && !draft.payment_method && paymentMethod !== lastPayment) setLastPayment(paymentMethod)

  const update = (next: OrderDraft) => {
    setDraft(next)
    setServerErrors({})
    setTotalChanged(null)
  }
  const set = (patch: Partial<OrderDraft>) => update({ ...draft, ...patch })
  const setAddress = (patch: Partial<OrderDraft['address']>) => update({ ...draft, address: { ...draft.address, ...patch } })

  // BD2a: a district with active delivery areas has one chosen (it can change the delivery fee).
  const areas = useShippingAreasQuery(draft.address.district_id)
  const areaList = sortAreas((areas.data ?? []).filter((a) => a.is_active))

  const codRefused = paymentMethod === 'cod' && !!quote && !!shippingMethodId && settled && quote.payment_method === null
  const clientErrors = tried ? validateDraft(draft, mode, { shippingMethodId, paymentMethod }, areaList.length > 0) : {}
  if (tried && codRefused && !clientErrors.payment_method) clientErrors.payment_method = t('webOrders.entry.codRefused')
  const errors: DraftErrors = { ...clientErrors, ...serverErrors }
  const otherErrors = Object.entries(serverErrors).filter(([k]) => !FIELD_KEYS.has(k) && !LINE_KEY.test(k))

  const contactPhone = normalizedPhone(draft.contact.phone)
  const divisionList = divisions.data ?? []
  const districtList = (districts.data ?? []).filter((d) => d.division_id === draft.address.division_id).sort((a, b) => a.name.localeCompare(b.name))
  const quoteLine = (variantId: string) => quote?.lines.find((l) => l.variant_id === variantId)

  const showTotalChange = (error: unknown) => {
    const preview = changedPreview(error)
    if (!preview || !debouncedInput) return false
    const previous = quoteQuery.data
    queryClient.setQueryData<StaffQuote>(orderEntryKeys.quote(debouncedInput), { ...(previous ?? {}), ...preview } as StaffQuote)
    setTotalChanged({ from: previous?.total ?? preview.total, to: preview.total })
    return true
  }

  const onError = (error: unknown) => {
    idempotency.settle(error)
    if (error instanceof ApiError && error.code === 'TOTAL_CHANGED') {
      if (!showTotalChange(error)) {
        setFormError(t('webOrders.entry.pricesChanged'))
        void quoteQuery.refetch()
      }
      return
    }
    const notEditable = notEditableMessage(error)
    if (notEditable) {
      setFormError(notEditable)
      return
    }
    if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
      setServerErrors(fieldErrorMap(error))
      setFormError(t('common.form.fixFields'))
      return
    }
    if (error instanceof ApiError && ['ITEMS_UNAVAILABLE', 'SHIPPING_UNAVAILABLE', 'PAYMENT_METHOD_UNAVAILABLE'].includes(error.code)) {
      setFormError(submitErrorMessage(error))
      void quoteQuery.refetch()
      return
    }
    setFormError(submitErrorMessage(error))
    if (isRetryable(error)) toast.message(t('webOrders.retrySafely'))
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    setTried(true)
    setFormError(null)
    setServerErrors({})
    const problems = validateDraft(draft, mode, { shippingMethodId, paymentMethod }, areaList.length > 0)
    if (Object.keys(problems).length > 0 || codRefused) {
      setFormError(t('common.form.fixFields'))
      return
    }
    if (!settled || !quote) return
    setTotalChanged(null)

    const onSuccess = (saved: WebOrder) => {
      idempotency.settle()
      toast.success(isEdit ? t('webOrders.entry.updated', { number: saved.number }) : t('webOrders.entry.placed', { number: saved.number }))
      leavingRef.current = true
      navigate(`/web-orders/${saved.id}`, { state: location.state })
    }

    if (isEdit && order) {
      const input = editBodyFrom(draft, shippingMethodId, quote.total)
      edit.mutate({ id: order.id, input, idempotencyKey: idempotency.keyFor({ id: order.id, input }) }, { onSuccess, onError })
    } else {
      const input = createBodyFrom(draft, { shippingMethodId, paymentMethod: paymentMethod as WebPaymentMethod }, quote.total)
      create.mutate({ input, idempotencyKey: idempotency.keyFor(input) }, { onSuccess, onError })
    }
  }

  const backTo = isEdit && order ? `/web-orders/${order.id}` : `/web-orders${(location.state as { orderList?: string } | null)?.orderList ?? ''}`
  const currency = quote?.currency ?? order?.currency ?? undefined

  return (
    <form noValidate onSubmit={submit} className="mx-auto flex w-full max-w-6xl flex-col gap-6" aria-label={isEdit ? t('webOrders.entry.changeOrder') : t('webOrders.board.newOrder')}>
      <UnsavedGuard when={dirty} leavingRef={leavingRef} />
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label={isEdit ? t('webOrders.entry.backToOrder') : t('webOrders.detail.back')}><Link to={backTo} state={location.state}><ArrowLeftIcon /></Link></Button>
        <h1 className="text-2xl font-semibold tracking-tight"><PageTitle>{isEdit && order ? rich(t('webOrders.entry.changeOrderNumber'), { number: <span className="font-mono">{order.number}</span> }) : t('webOrders.board.newOrder')}</PageTitle></h1>
      </div>
      <p className="-mt-4 text-sm text-muted-foreground">
        {isEdit ? t('webOrders.entry.introEdit') : t('webOrders.entry.introCreate')}
      </p>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Section title={t('webOrders.col.customer')}>
            {draft.customer ? (
              <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2 text-sm" data-testid="linked-customer">
                <UserIcon className="size-4 text-muted-foreground" aria-hidden />
                <span>{rich(t('webOrders.entry.linked'), { name: <span className="font-medium">{draft.customer.name}</span> })}{draft.customer.code && <span className="text-muted-foreground"> ({draft.customer.code})</span>}</span>
                {!isEdit && (
                  <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={() => set({ customer: null })}>
                    <XIcon data-icon="inline-start" /> {t('webOrders.entry.unlink')}
                  </Button>
                )}
              </div>
            ) : (
              !isEdit && can('customers.view') && (
                <div className="flex flex-wrap items-center gap-2">
                  <CustomerSearch onSelect={(c) => update(withCustomer(draft, c))} />
                  <span className="text-sm text-muted-foreground">{t('webOrders.entry.orTypeNew')}</span>
                </div>
              )
            )}
            {errors.customer_id && <ErrorText>{errors.customer_id}</ErrorText>}
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label={t('webOrders.detail.name')} error={errors['contact.name']}>
                <Input value={draft.contact.name} maxLength={120} autoComplete="off" onChange={(e) => update(withContact(draft, { name: e.target.value }))} />
              </FormField>
              <FormField label={t('webOrders.entry.mobile')} error={errors['contact.phone']}>
                <Input value={draft.contact.phone} inputMode="tel" placeholder="01XXXXXXXXX" autoComplete="off" onChange={(e) => update(withContact(draft, { phone: e.target.value }))} />
              </FormField>
              <FormField label={t('webOrders.entry.emailOptional')} error={errors['contact.email']} hint={t('webOrders.entry.emailHint')} className="sm:col-span-2">
                <Input type="email" value={draft.contact.email} maxLength={190} autoComplete="off" onChange={(e) => update(withContact(draft, { email: e.target.value }))} />
              </FormField>
            </div>
            {can('web_orders.view') && <PhoneHistoryStrip phone={contactPhone} />}
          </Section>

          <Section title={t('webOrders.entry.products')}>
            {can('products.view') ? (
              <div className="max-w-md">
                <VariantPicker value={null} aria-label={t('webOrders.entry.addProduct')} onChange={(o) => update(withLineAdded(draft, { variant_id: o.id, label: o.label, sku: o.sku }))} />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t('webOrders.entry.noProductPermission')}</p>
            )}
            {errors.lines && <ErrorText>{errors.lines}</ErrorText>}
            {draft.lines.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('webOrders.entry.noProducts')}</p>
            ) : (
              <ul className="flex flex-col divide-y rounded-md border" aria-label={t('webOrders.entry.lines')}>
                {draft.lines.map((line, i) => {
                  const priced = quoteLine(line.variant_id)
                  const issue = lineIssue(priced)
                  const qtyError = errors[`lines.${i}.quantity`] ?? errors[`lines.${i}.variant_id`]
                  return (
                    <li key={line.variant_id} className="flex flex-wrap items-start gap-3 p-3" data-testid={`line-${line.variant_id}`}>
                      <div className="min-w-0 flex-1 basis-48">
                        <div className="font-medium">{line.label}</div>
                        <div className="text-xs text-muted-foreground">
                          {line.sku && <span className="font-mono">{line.sku}</span>}
                          {priced && <> · {t('webOrders.entry.each', { price: money(priced.unit_price) })}</>}
                          {priced && priced.available !== null && priced.available !== undefined && <> · {t('webOrders.entry.inStock', { quantity: trimDecimal(priced.available) })}</>}
                        </div>
                        {issue && <p className="mt-1 flex items-center gap-1 text-sm text-destructive" role="alert"><AlertTriangleIcon className="size-4" aria-hidden />{issue}</p>}
                        {qtyError && <ErrorText>{qtyError}</ErrorText>}
                      </div>
                      <div className="flex items-center gap-2">
                        <Label htmlFor={`qty-${i}`} className="sr-only">{t('webOrders.entry.quantityOf', { name: line.label })}</Label>
                        <Input
                          id={`qty-${i}`}
                          className="w-24 text-right"
                          inputMode="decimal"
                          value={line.quantity}
                          aria-invalid={qtyError || issue ? true : undefined}
                          onChange={(e) => set({ lines: draft.lines.map((l, j) => (j === i ? { ...l, quantity: e.target.value } : l)) })}
                        />
                        <span className="w-28 text-right font-mono text-sm" data-testid="line-total">{priced ? money(priced.line_total) : '—'}</span>
                        <Button type="button" variant="ghost" size="icon" aria-label={t('webOrders.entry.remove', { name: line.label })} onClick={() => set({ lines: draft.lines.filter((_, j) => j !== i) })}>
                          <Trash2Icon />
                        </Button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </Section>

          <Section title={t('webOrders.totals.delivery')}>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label={t('webOrders.entry.recipientName')} error={errors['address.recipient_name']}>
                <Input value={draft.address.recipient_name} maxLength={120} autoComplete="off" onChange={(e) => update({ ...draft, recipientEdited: true, address: { ...draft.address, recipient_name: e.target.value } })} />
              </FormField>
              <FormField label={t('webOrders.entry.recipientMobile')} error={errors['address.phone']}>
                <Input value={draft.address.phone} inputMode="tel" placeholder="01XXXXXXXXX" autoComplete="off" onChange={(e) => update({ ...draft, recipientEdited: true, address: { ...draft.address, phone: e.target.value } })} />
              </FormField>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="order-division">{t('webOrders.entry.division')}</Label>
                <Select value={draft.address.division_id !== null ? String(draft.address.division_id) : ''} onValueChange={(v) => setAddress({ division_id: Number(v), district_id: null, area_id: '' })}>
                  <SelectTrigger id="order-division" className="w-full" aria-invalid={errors['address.division_id'] ? true : undefined}><SelectValue placeholder={t('webOrders.entry.chooseDivision')} /></SelectTrigger>
                  <SelectContent>
                    {divisionList.map((d) => <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                {errors['address.division_id'] && <ErrorText>{errors['address.division_id']}</ErrorText>}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="order-district">{t('webOrders.entry.district')}</Label>
                <Select value={draft.address.district_id !== null ? String(draft.address.district_id) : ''} onValueChange={(v) => setAddress({ district_id: Number(v), area_id: '' })} disabled={draft.address.division_id === null}>
                  <SelectTrigger id="order-district" className="w-full" aria-invalid={errors['address.district_id'] ? true : undefined}><SelectValue placeholder={t('webOrders.entry.chooseDistrict')} /></SelectTrigger>
                  <SelectContent>
                    {districtList.map((d) => <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                {errors['address.district_id'] && <ErrorText>{errors['address.district_id']}</ErrorText>}
              </div>
              {areaList.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="order-area">{t('webOrders.entry.areaThana')}</Label>
                  <Select value={draft.address.area_id} onValueChange={(v) => setAddress({ area_id: v })}>
                    <SelectTrigger id="order-area" className="w-full" aria-invalid={errors['address.area_id'] ? true : undefined}><SelectValue placeholder={t('webOrders.entry.chooseArea')} /></SelectTrigger>
                    <SelectContent>
                      {areaList.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {errors['address.area_id'] && <ErrorText>{errors['address.area_id']}</ErrorText>}
                </div>
              ) : (
                <FormField label={t('webOrders.entry.areaOptional')} error={errors['address.area'] ?? errors['address.area_id']}>
                  <Input value={draft.address.area} maxLength={120} onChange={(e) => setAddress({ area: e.target.value })} />
                </FormField>
              )}
              <FormField label={t('webOrders.entry.postcode')} error={errors['address.postcode']}>
                <Input value={draft.address.postcode} maxLength={10} inputMode="numeric" onChange={(e) => setAddress({ postcode: e.target.value })} />
              </FormField>
              <FormField label={t('webOrders.detail.address')} error={errors['address.address_line']} className="sm:col-span-2">
                <Input value={draft.address.address_line} maxLength={255} placeholder={t('webOrders.entry.addressPlaceholder')} onChange={(e) => setAddress({ address_line: e.target.value })} />
              </FormField>
            </div>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1.5 text-sm font-medium">{t('webOrders.entry.deliveryMethod')}</legend>
              {!quote || draft.address.district_id === null ? (
                <p className="text-sm text-muted-foreground">{t('webOrders.entry.deliveryMethodsHint')}</p>
              ) : quote.shipping_methods.length === 0 ? (
                <p className="text-sm text-destructive">{t('webOrders.entry.noDeliveryMethod')}</p>
              ) : (
                quote.shipping_methods.map((m) => {
                  const eta = etaLabel(m.eta_min_days, m.eta_max_days)
                  const note = deliveryFeeNote(m)
                  return (
                    <label key={m.id} className="flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm has-[:checked]:border-primary">
                      <input type="radio" name="shipping-method" className="mt-0.5 size-4 accent-primary" checked={shippingMethodId === m.id} onChange={() => set({ shipping_method_id: m.id })} />
                      <span className="flex-1">
                        <span className="font-medium">{m.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {[eta, m.free_over ? t('webOrders.entry.freeFrom', { amount: money(m.free_over) }) : null, m.cod_allowed ? null : t('webOrders.entry.noCod')].filter(Boolean).join(' · ')}
                        </span>
                        {note && <span className="block text-xs text-muted-foreground" data-testid="delivery-fee-note">{note}</span>}
                      </span>
                      <span className="font-mono">{isZeroDecimal(m.fee) ? t('webOrders.totals.free') : money(m.fee)}</span>
                    </label>
                  )
                })
              )}
              {errors.shipping_method_id && <ErrorText>{errors.shipping_method_id}</ErrorText>}
            </fieldset>
          </Section>

          <Section title={t('webOrders.entry.paymentAndNotes')}>
            {isEdit ? (
              <p className="text-sm"><span className="text-muted-foreground">{t('webOrders.entry.paymentColon')}</span> <span className="font-medium">{order && serverLabel(order.payment_method_label, paymentMethodLabel(order.payment_method))}</span> <span className="text-muted-foreground">{t('webOrders.entry.cannotChange')}</span></p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-1.5 text-sm font-medium">{t('webOrders.col.payment')}</legend>
                  {!quote ? (
                    <p className="text-sm text-muted-foreground">{t('webOrders.entry.paymentMethodsHint')}</p>
                  ) : quote.payment_methods.length === 0 ? (
                    <p className="text-sm text-destructive">{t('webOrders.entry.noPaymentMethod')}</p>
                  ) : (
                    quote.payment_methods.map((m) => (
                      <label key={m.code} className="flex cursor-pointer items-center gap-2 text-sm">
                        <input type="radio" name="payment-method" className="size-4 accent-primary" checked={paymentMethod === m.code} onChange={() => set({ payment_method: m.code })} />
                        {m.name || paymentMethodLabel(m.code)}
                      </label>
                    ))
                  )}
                  {isSendMoneyCode(paymentMethod) && (
                    <p className="text-sm text-muted-foreground" data-testid="send-money-note">{t('webOrders.entry.sendMoneyNote')}</p>
                  )}
                  {errors.payment_method && <ErrorText>{errors.payment_method}</ErrorText>}
                </fieldset>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="order-channel">{t('webOrders.entry.channel')}</Label>
                  <Select value={draft.channel} onValueChange={(v) => set({ channel: v as OrderChannel })}>
                    <SelectTrigger id="order-channel" className="w-full" aria-invalid={errors.channel ? true : undefined}><SelectValue placeholder={t('webOrders.entry.choose')} /></SelectTrigger>
                    <SelectContent>
                      {ORDER_CHANNELS.map((c) => <SelectItem key={c} value={c}>{channelLabel(c)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {errors.channel && <ErrorText>{errors.channel}</ErrorText>}
                </div>
              </div>
            )}
            <FormField
              label={t('webOrders.entry.coupon')}
              error={errors.coupon_code ?? (quote?.coupon && !quote.coupon.applied && draft.coupon_code.trim() ? (quote.coupon.message ?? t('webOrders.entry.couponNotApplied')) : undefined)}
              hint={quote?.coupon_code && quote.coupon?.applied ? (quote.coupon.promotion_name ? t('webOrders.entry.couponAppliedName', { name: quote.coupon.promotion_name }) : t('webOrders.entry.couponApplied')) : undefined}
            >
              <Input className="max-w-xs font-mono" value={draft.coupon_code} maxLength={50} autoComplete="off" onChange={(e) => set({ coupon_code: e.target.value })} />
            </FormField>
            <FormField label={t('webOrders.form.noteOptional')} error={errors.notes} hint={t('webOrders.entry.noteHint')}>
              <Textarea value={draft.notes} maxLength={NOTES_MAX} rows={2} onChange={(e) => set({ notes: e.target.value })} />
            </FormField>
            {isEdit && (
              <FormField label={t('webOrders.entry.reason')} error={errors.reason} hint={t('webOrders.entry.reasonHint')}>
                <Input value={draft.reason} maxLength={REASON_MAX} onChange={(e) => set({ reason: e.target.value })} />
              </FormField>
            )}
          </Section>
        </div>

        <Card className="lg:sticky lg:top-4">
          <CardHeader><CardTitle>{t('webOrders.totals.title')}</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-4">
            {!quoteInput ? (
              <p className="text-sm text-muted-foreground">{t('webOrders.entry.totalsHint')}</p>
            ) : quoteQuery.error && !quote ? (
              <p role="alert" className="text-sm text-destructive">{t('webOrders.entry.totalsFailed', { message: errorMessage(quoteQuery.error) })}</p>
            ) : !quote ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2Icon className="size-4 animate-spin" /> {t('webOrders.entry.workingOut')}</p>
            ) : (
              <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm" aria-label={t('webOrders.totals.label')} aria-busy={!settled}>
                <dt className="text-muted-foreground">{t('webOrders.totals.subtotal')}</dt><dd className="text-right font-mono">{money(quote.subtotal)}</dd>
                {quote.promotions.filter((p) => p.kind !== 'shipping').map((p, i) => (
                  <PromotionRow key={i} name={p.name} detail={promotionKindLabel(p.kind)} amount={p.amount} />
                ))}
                <dt className="text-muted-foreground">{quote.prices_include_tax ? t('webOrders.totals.vatIncluded') : t('webOrders.totals.vat')}</dt><dd className="text-right font-mono">{money(quote.tax_total)}</dd>
                <dt className="text-muted-foreground">{t('webOrders.totals.delivery')}{!isZeroDecimal(quote.shipping_discount) && <span className="block text-xs">{t('webOrders.totals.waived', { amount: money(quote.shipping_discount) })}</span>}</dt>
                <dd className="text-right font-mono">{shippingMethodId ? (isZeroDecimal(quote.shipping_total) ? t('webOrders.totals.free') : money(quote.shipping_total)) : '—'}</dd>
                {!isZeroDecimal(quote.cod_fee) && <><dt className="text-muted-foreground">{t('webOrders.totals.codFee')}</dt><dd className="text-right font-mono">{money(quote.cod_fee)}</dd></>}
                <dt className="font-semibold">{t('webOrders.col.total')}</dt><dd className="text-right font-mono font-semibold" data-testid="quote-total">{money(quote.total, currency)}</dd>
              </dl>
            )}
            {quoteQuery.error && quote && <p className="text-xs text-destructive">{t('webOrders.entry.totalsUpdateFailed', { message: errorMessage(quoteQuery.error) })}</p>}
            {!settled && quote && !quoteQuery.error && <p className="flex items-center gap-1 text-xs text-muted-foreground"><Loader2Icon className="size-3 animate-spin" /> {t('webOrders.entry.updating')}</p>}

            {totalChanged && (
              <div role="alert" className="rounded-md border border-warning/40 bg-warning/10 p-2 text-sm" data-testid="total-changed">
                <p className="font-medium">{t('webOrders.entry.totalChanged', { amount: money(totalChanged.to, currency) })}</p>
                <p>{t(isEdit ? 'webOrders.entry.totalChangedEdit' : 'webOrders.entry.totalChangedCreate', { amount: money(totalChanged.from, currency) })}</p>
              </div>
            )}
            {formError && !totalChanged && (
              <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-2 text-sm">
                <p>{formError}</p>
                {otherErrors.length > 0 && <ul className="mt-1 list-disc pl-5">{otherErrors.map(([k, m]) => <li key={k}>{m}</li>)}</ul>}
              </div>
            )}

            <Button type="submit" disabled={saving || (quoteInput !== null && !settled)}>
              {saving && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {isEdit ? t('webOrders.entry.saveChanges') : t('webOrders.entry.placeOrder')}
            </Button>
            {!isEdit && paymentMethod === 'cod' && (
              <p className="text-xs text-muted-foreground"><Badge variant="info">COD</Badge> {t('webOrders.entry.codConfirmed')}</p>
            )}
            <Button asChild variant="ghost"><Link to={backTo} state={location.state}>{t('common.cancel')}</Link></Button>
          </CardContent>
        </Card>
      </div>
    </form>
  )
}

function PromotionRow({ name, detail, amount }: { name: string; detail: string; amount: string }) {
  const { money } = useI18n()
  return (
    <>
      <dt className="text-muted-foreground">{name}<span className="block text-xs">{detail}</span></dt>
      <dd className="text-right font-mono text-success-soft-foreground">−{money(amount)}</dd>
    </>
  )
}

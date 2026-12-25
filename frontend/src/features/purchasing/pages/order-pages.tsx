import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeftIcon, BanIcon, BellRingIcon, CalendarClockIcon, CheckIcon, Loader2Icon, MailIcon, MessageSquarePlusIcon, PackageCheckIcon, PackageXIcon, PlusIcon, SendIcon, TagIcon, XCircleIcon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { CardHead } from '@/components/common/card-head'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { emptyLine, packValues, type LineValue } from '@/components/common/line-values'
import { LinesEditor } from '@/components/common/lines-editor'
import { ExportMenu } from '@/components/common/export-menu'
import { PageTitle } from '@/components/common/page-head'
import { PageHeader } from '@/components/common/page-header'
import { PageFields, PageForm, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { useItemWords } from '@/components/common/page-part-context'
import { PdfButton } from '@/components/common/pdf-button'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { StoreSelect } from '@/components/common/store-select'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { PURCHASING_TABS } from '@/features/inventory/sections'
import { linesSchema, toPurchaseApiLine } from '@/features/inventory/lines'
import { DocumentLinesTable, LinesTotalsPreview } from '@/features/purchasing/components/document-totals'
import { SupplierSelect } from '@/features/purchasing/components/supplier-select'
import { ListFilterBar, SupplierFilter } from '@/features/purchasing/components/list-filters'
import { useListFilters } from '@/features/purchasing/list-filters'
import { DeliveryActionDialog, type DeliveryAction } from '@/features/purchasing/components/delivery-actions'
import { orderTracking } from '@/features/purchasing/deliveries'
import { PurchaseOrderCatalogHints } from '@/features/supply-chain/components/po-catalog-hints'
import { PROCUREMENT_PERMISSIONS, usePurchaseOrderApprovalMutation } from '@/features/procurement/api'
import { mayApprove } from '@/features/procurement/procurement'
import { ApprovalLevelBadge, ReasonDialog, Timeline } from '@/features/procurement/components/shared'
import { historyTimeline, APPROVAL_LEVEL } from '@/features/procurement/procurement'
import { useIdempotencyKey } from '@/features/returns/api'
import {
  PO_STATUS,
  poStatusLabel,
  purchaseOrderPdfPath,
  today,
  useEmailPurchaseOrderMutation,
  usePurchaseOrderQuery,
  usePurchaseOrdersQuery,
  usePurchaseOrderStatusMutation,
  useSavePurchaseOrderMutation,
  type PurchaseOrder,
  type PurchaseOrderStatus,
} from '@/features/purchasing/api'
import { fieldErrorMap, handleFormError } from '@/lib/forms'
import { useSupplierQuery } from '@/features/suppliers/api'
import { formatDateTime } from '@/features/web-orders/orders'
import { errorMessage } from '@/i18n/api-errors'
import { currentI18n, useI18n } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'
import { trimDecimal } from '@/lib/money'

const ALL_STATUSES = '__all__'

export function PurchaseOrdersPage() {
  const can = useCan()
  const { t, money: formatMoney } = useI18n()
  // UX-PU-02: search, status and supplier, in the URL.
  const filters = useListFilters(['status', 'supplier_id'] as const)
  const { data, error, isPending, refetch } = usePurchaseOrdersQuery({ page: filters.page, ...filters.query })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('purchasing.title')}
        description={t('purchasing.orders.description')}
        actions={
          <>
            <PageItem id="export"><ExportMenu list="purchaseOrders" title={t('purchasing.export.purchaseOrders')} query={filters.query} disabled={!data?.items.length} /></PageItem>
            {can('purchases.manage') && <PageItem id="create">{(words) => <Button asChild><Link to="/purchasing/orders/new"><PlusIcon data-icon="inline-start" /> {words(t('purchasing.orders.new'))}</Link></Button>}</PageItem>}
          </>
        }
      />
      <SectionTabs tabs={PURCHASING_TABS} label={t('purchasing.sections')} />
      <ListFilterBar search={filters.values.q} onSearch={(q) => filters.set({ q })} searchLabel={t('purchasing.orders.search')} placeholder={t('purchasing.orders.searchPlaceholder')}>
        <PageItem id="status">
          <Select value={filters.values.status || ALL_STATUSES} onValueChange={(v) => filters.set({ status: v === ALL_STATUSES ? '' : v })}>
            <SelectTrigger className="w-full sm:w-48" aria-label={t('purchasing.filter.status')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_STATUSES}>{t('purchasing.filter.allStatuses')}</SelectItem>
              {(Object.keys(PO_STATUS) as PurchaseOrderStatus[]).map((s) => <SelectItem key={s} value={s}>{poStatusLabel(s)}</SelectItem>)}
            </SelectContent>
          </Select>
        </PageItem>
        <PageItem id="supplier"><SupplierFilter value={filters.values.supplier_id} onChange={(supplier_id) => filters.set({ supplier_id })} /></PageItem>
      </ListFilterBar>
      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={5} label={t('purchasing.orders.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          filters.filtered
            ? <EmptyState title={t('purchasing.filter.noMatch')} action={<Button variant="outline" onClick={filters.clear}>{t('purchasing.filter.clear')}</Button>} />
            : <EmptyState title={t('purchasing.orders.empty')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="number">{t('purchasing.col.number')}</TableHead>
                    <TableHead column="supplier">{t('purchasing.col.supplier')}</TableHead>
                    <TableHead column="store" className="hidden md:table-cell">{t('purchasing.col.store')}</TableHead>
                    <TableHead column="status">{t('purchasing.col.status')}</TableHead>
                    <TableHead column="ordered" className="hidden sm:table-cell">{t('purchasing.col.ordered')}</TableHead>
                    <TableHead column="total" className="text-right">{t('purchasing.col.total')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((o) => (
                    <TableRow key={o.id}>
                      <TableCell column="number"><Link to={`/purchasing/orders/${o.id}`} className="font-mono text-sm underline-offset-4 hover:underline">{o.number}</Link></TableCell>
                      <TableCell column="supplier" className="text-sm">{o.supplier?.name}</TableCell>
                      <TableCell column="store" className="hidden text-sm md:table-cell">{o.store?.name}</TableCell>
                      <TableCell column="status"><Badge variant={PO_STATUS[o.status].variant}>{poStatusLabel(o.status)}</Badge></TableCell>
                      <TableCell column="ordered" className="hidden text-sm sm:table-cell">{o.order_date}</TableCell>
                      <TableCell column="total" className="text-right font-mono">{formatMoney(o.total, o.currency)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={filters.setPage} /></PagePart>
          </>
        )}
      </PagePart>
    </div>
  )
}

const LINE_OPTIONS = { cost: 'required', tax: true, discount: true } as const
const schema = z.object({
  supplier_id: z.string().min(1, 'purchasing.validation.chooseSupplier'),
  store_id: z.string().min(1, 'purchasing.validation.chooseStore'),
  order_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'purchasing.validation.required'),
  expected_date: z.string(),
  notes: z.string().max(2000),
  lines: linesSchema(LINE_OPTIONS),
})
type Values = z.infer<typeof schema>

function toFormLines(order: PurchaseOrder): LineValue[] {
  return (order.lines ?? []).map((l) => ({
    ...emptyLine(),
    variant: l.variant && {
      id: l.variant.id,
      label: l.variant.variant_name ? `${l.variant.product_name} — ${l.variant.variant_name}` : l.variant.product_name,
      sku: l.variant.sku,
      unit_code: l.variant.unit_code,
      allow_decimal: l.variant.allow_decimal,
      track_stock: true,
      track_batches: l.variant.track_batches,
      tax_rate: l.tax_rate,
    },
    quantity: trimDecimal(l.quantity),
    unit_cost: trimDecimal(l.unit_cost),
    tax_rate: trimDecimal(l.tax_rate),
    discount_percent: trimDecimal(l.discount_percent ?? ''),
    bonus_quantity: trimDecimal(l.bonus_quantity ?? ''),
    // SC8: a line ordered in cartons is edited in cartons.
    ...packValues(l, l.quantity),
  }))
}

const isPreApproved = (order: PurchaseOrder): boolean => order.pre_approved ?? (order.pre_approved_amount != null)
const preApprovalTitle = (order: PurchaseOrder): string => {
  const { t, money } = currentI18n()
  return order.pre_approval_limit ? t('purchasing.order.preApprovalLimit', { amount: money(order.pre_approval_limit, order.currency) }) : t('purchasing.order.preApprovalWithin')
}

/** Where the order came from (requisition / RFQ) and why an approval was rejected. */
function OrderOrigin({ order }: { order: PurchaseOrder }) {
  const { t } = useI18n()
  const links = [
    order.requisition && { label: t('purchasing.order.fromRequisition'), to: `/purchasing/requisitions/${order.requisition.id}`, number: order.requisition.number },
    order.rfq && { label: t('purchasing.order.fromRfq'), to: `/purchasing/rfqs/${order.rfq.id}`, number: order.rfq.number },
  ].filter((l) => !!l)
  return (
    <>
      {order.rejection_reason && order.status === 'draft' && (
        <PageItem id="rejection">
          <div role="note" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
            <span className="font-medium">{order.rejected_by ? t('purchasing.order.rejectedBy', { name: order.rejected_by.name }) : t('purchasing.order.rejected')}</span> {order.rejection_reason}
          </div>
        </PageItem>
      )}
      {links.length > 0 && (
        <PageItem id="origin">
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {links.map((l) => (
              <span key={l.to}>
                {rich(l.label, { number: <Link to={l.to} className="font-mono text-foreground underline-offset-4 hover:underline">{l.number}</Link> })}
              </span>
            ))}
          </p>
        </PageItem>
      )}
    </>
  )
}

/** ST2b: send the order PDF to the supplier; the address is prefilled from the supplier record. */
function EmailOrderDialog({ order, onClose }: { order: PurchaseOrder; onClose: () => void }) {
  const can = useCan()
  const { t } = useI18n()
  const email = useEmailPurchaseOrderMutation()
  const supplier = useSupplierQuery(can('suppliers.view') ? order.supplier?.id : undefined)
  const [to, setTo] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const address = to ?? supplier.data?.email ?? ''

  const send = (e: FormEvent) => {
    e.preventDefault()
    setErrors({})
    email.mutate({ id: order.id, to: address.trim() || undefined }, {
      onSuccess: (r) => {
        toast.success(t('purchasing.email.sent', { number: order.number, to: r.emailed_to }))
        onClose()
      },
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={send} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t('purchasing.email.title', { number: order.number })}</DialogTitle>
            <DialogDescription>{t('purchasing.email.description', { supplier: order.supplier?.name ?? t('purchasing.theSupplierStart') })}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="po-email-to">{t('purchasing.email.to')}</Label>
            <Input id="po-email-to" type="email" value={address} placeholder={supplier.isFetching ? t('common.loadingEllipsis') : 'supplier@example.com'} onChange={(e) => setTo(e.target.value)} aria-invalid={!!errors.to || undefined} />
            {errors.to && <p className="text-sm text-destructive">{errors.to}</p>}
          </div>
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={email.isPending}>
              {email.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SendIcon data-icon="inline-start" />}
              {t('purchasing.email.send')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** The list in a card, named as the card's heading says (a page design can change those words). */
function NamedList({ label, children }: { label: string; children: ReactNode }) {
  const words = useItemWords()
  return <ol className="flex flex-col gap-3 text-sm" aria-label={words('heading', label)}>{children}</ol>
}

function OrderView({ order }: { order: PurchaseOrder }) {
  const me = useAuth()
  const can = useCan()
  const { t, money: formatMoney } = useI18n()
  const navigate = useNavigate()
  const status = usePurchaseOrderStatusMutation()
  const approval = usePurchaseOrderApprovalMutation()
  const approveKey = useIdempotencyKey()
  const rejectKey = useIdempotencyKey()
  const [confirm, setConfirm] = useState<'place' | 'cancel' | 'approve' | null>(null)
  const [rejecting, setRejecting] = useState(false)
  const [rejectError, setRejectError] = useState<string | null>(null)
  const closeKey = useIdempotencyKey()
  // PU-04: place / cancel replay their first answer when retried.
  const actionKey = useIdempotencyKey()
  const [closing, setClosing] = useState(false)
  const [closeError, setCloseError] = useState<string | null>(null)
  const [emailing, setEmailing] = useState(false)
  const [tracking, setTracking] = useState<DeliveryAction | null>(null)
  const { original, changes, followUps } = orderTracking(order)
  const originally = original && original !== order.expected_date ? original : null
  const receivable = order.status === 'ordered' || order.status === 'partially_received'
  const pending = order.status === 'pending_approval'
  const approver = pending && mayApprove({ approval_level: order.approval_level, owner: order.submitted_by ?? order.created_by, can_approve: order.can_approve }, me, can)

  const decide = (decision: 'approve' | 'reject', reason?: string) => {
    const key = decision === 'approve' ? approveKey : rejectKey
    const payload = { id: order.id, action: decision, reason }
    setRejectError(null)
    approval.mutate({ ...payload, idempotencyKey: key.keyFor(payload) }, {
      onSuccess: (o) => {
        key.settle()
        setRejecting(false)
        setConfirm(null)
        toast.success(t(decision === 'approve' ? 'purchasing.order.approved' : 'purchasing.order.sentBack', { number: o.number }))
      },
      onError: (e) => {
        key.settle(e)
        if (decision === 'reject') setRejectError(errorMessage(e))
        else {
          setConfirm(null)
          toast.error(errorMessage(e))
        }
      },
    })
  }

  // ST2a: stop expecting the rest of a partly received order.
  const closeShort = (reason: string) => {
    const payload = { id: order.id, action: 'close' as const, reason }
    setCloseError(null)
    status.mutate({ ...payload, idempotencyKey: closeKey.keyFor(payload) }, {
      onSuccess: (o) => {
        closeKey.settle()
        setClosing(false)
        toast.success(t('purchasing.order.closedShort', { number: o.number }))
      },
      onError: (e) => {
        closeKey.settle(e)
        setCloseError(errorMessage(e))
      },
    })
  }

  return (
    <PageLayout className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PagePart id="header">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <PageItem id="back"><Button asChild variant="ghost" size="icon" aria-label={t('purchasing.order.back')}><Link to="/purchasing/orders"><ArrowLeftIcon /></Link></Button></PageItem>
            <h1 className="font-heading text-2xl font-semibold tracking-tight">{order.number}</h1>
            <PageItem id="status"><Badge variant={PO_STATUS[order.status].variant}>{poStatusLabel(order.status)}</Badge></PageItem>
            {pending && <PageItem id="approval_level"><ApprovalLevelBadge level={order.approval_level} /></PageItem>}
            {isPreApproved(order) && <PageItem id="pre_approved">{(words) => <Badge variant="success" title={preApprovalTitle(order)}>{words(t('purchasing.order.preApproved'))}</Badge>}</PageItem>}
          </div>
          <PageItems className="flex flex-wrap gap-2">
            <PageItem id="print">{(words) => <PdfButton path={purchaseOrderPdfPath(order.id)} filename={`${order.number}.pdf`} label={words(t('purchasing.print'))} />}</PageItem>
            {can('purchases.manage') && receivable && (
              <PageItem id="email">{(words) => <Button variant="outline" onClick={() => setEmailing(true)}><MailIcon data-icon="inline-start" /> {words(t('purchasing.emailSupplier'))}</Button>}</PageItem>
            )}
            {can('purchases.manage') && receivable && (
              <>
                <PageItem id="change_date">{(words) => <Button variant="outline" onClick={() => setTracking('date')}><CalendarClockIcon data-icon="inline-start" /> {words(t('purchasing.order.changeDate'))}</Button>}</PageItem>
                <PageItem id="follow_up">{(words) => <Button variant="outline" onClick={() => setTracking('follow-up')}><MessageSquarePlusIcon data-icon="inline-start" /> {words(t('purchasing.order.addFollowUp'))}</Button>}</PageItem>
                <PageItem id="remind">{(words) => <Button variant="outline" onClick={() => setTracking('remind')}><BellRingIcon data-icon="inline-start" /> {words(t('purchasing.order.emailReminder'))}</Button>}</PageItem>
              </>
            )}
            {can('products.view') && order.status !== 'cancelled' && (
              <PageItem id="labels">{(words) => <Button asChild variant="outline"><Link to={`/products/labels?purchase_order_id=${order.id}`}><TagIcon data-icon="inline-start" /> {words(t('purchasing.printLabels'))}</Link></Button>}</PageItem>
            )}
            {approver && (
              <>
                <PageItem id="reject">{(words) => <Button variant="outline" onClick={() => { setRejectError(null); setRejecting(true) }}><BanIcon data-icon="inline-start" /> {words(t('purchasing.order.reject'))}</Button>}</PageItem>
                <PageItem id="approve">{(words) => <Button onClick={() => setConfirm('approve')}><CheckIcon data-icon="inline-start" /> {words(t('purchasing.order.approve'))}</Button>}</PageItem>
              </>
            )}
            {can('purchases.manage') && (order.status === 'draft' || order.status === 'ordered') && (
              <PageItem id="cancel">{(words) => <Button variant="outline" onClick={() => setConfirm('cancel')}><XCircleIcon data-icon="inline-start" /> {words(t('purchasing.order.cancelOrder'))}</Button>}</PageItem>
            )}
            {can('purchases.manage') && order.status === 'partially_received' && (
              <PageItem id="close_short">{(words) => <Button variant="outline" onClick={() => { setCloseError(null); setClosing(true) }}><PackageXIcon data-icon="inline-start" /> {words(t('purchasing.order.closeShort'))}</Button>}</PageItem>
            )}
            {can('purchases.receive') && receivable && (
              <PageItem id="receive">{(words) => <Button onClick={() => navigate(`/purchasing/receipts/new?order=${order.id}`)}><PackageCheckIcon data-icon="inline-start" /> {words(t('purchasing.order.receiveGoods'))}</Button>}</PageItem>
            )}
          </PageItems>
        </div>
      </PagePart>
      <PagePart id="notices">
        {pending && !approver && (
          <PageItem id="waiting">
            <div role="note" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
              {order.submitted_by ? t('purchasing.order.waitingBy', { name: order.submitted_by.name }) : t('purchasing.order.waiting')}
              {can(PROCUREMENT_PERMISSIONS.approve) || can(PROCUREMENT_PERMISSIONS.approveHigh) ? t('purchasing.order.cannotApprove') : ''}
            </div>
          </PageItem>
        )}
        <OrderOrigin order={order} />
        {order.emailed_at && (
          <PageItem id="emailed">
            <p role="note" className="text-sm text-muted-foreground">
              {rich(t('purchasing.emailedTo'), { to: <span className="text-foreground">{order.emailed_to}</span>, date: formatDateTime(order.emailed_at, me.organization?.timezone) })}
            </p>
          </PageItem>
        )}
        {order.status === 'closed' && (
          <PageItem id="closed">
            <div role="note" className="rounded-md border p-3 text-sm">
              <span className="font-medium">{order.closed_at ? t('purchasing.order.closedOn', { date: order.closed_at.slice(0, 10) }) : t('purchasing.order.closed')}</span> {order.close_reason ?? '—'}
              <span className="text-muted-foreground">{t('purchasing.order.closedNote')}</span>
            </div>
          </PageItem>
        )}
      </PagePart>
      <PagePart id="info">
        <Card>
          <PageFields as={CardContent} className="grid gap-2 pt-6 text-sm sm:grid-cols-3">
            <PageItem id="supplier">{(words) => <div><span className="text-muted-foreground">{words(t('purchasing.order.supplier'))}</span><div className="font-medium">{order.supplier?.name}</div></div>}</PageItem>
            <PageItem id="store">{(words) => <div><span className="text-muted-foreground">{words(t('purchasing.order.deliverTo'))}</span><div className="font-medium">{order.store?.name} · {order.store?.branch_name}</div></div>}</PageItem>
            <PageItem id="dates">{(words) => <div><span className="text-muted-foreground">{words(t('purchasing.order.orderedExpected'))}</span><div className="font-medium">{order.order_date} / {order.expected_date ?? '—'}{originally && <span className="font-normal text-muted-foreground">{t('purchasing.order.originally', { date: originally })}</span>}</div></div>}</PageItem>
            {order.notes && <PageItem id="notes">{(words) => <div className="sm:col-span-3"><span className="text-muted-foreground">{words(t('purchasing.order.notes'))}</span><div>{order.notes}</div></div>}</PageItem>}
          </PageFields>
        </Card>
      </PagePart>
      <PagePart id="lines">
        <DocumentLinesTable
          lines={order.lines ?? []}
          currency={order.currency}
          subtotal={order.subtotal}
          taxTotal={order.tax_total}
          total={order.total}
          discounts
          extra={{ id: 'received', header: t('purchasing.order.received'), cell: (l) => trimDecimal(l.received_quantity ?? '0') }}
        />
      </PagePart>
      {(order.history ?? []).length > 0 && (
        <PagePart id="history">
          <Card>
            <CardHead title={t('purchasing.order.history')} />
            <CardContent><Timeline entries={historyTimeline(order.history ?? [])} timeZone={me.organization?.timezone} label={t('purchasing.order.historyLabel')} /></CardContent>
          </Card>
        </PagePart>
      )}
      {(changes.length > 0 || followUps.length > 0) && (
        <PageLayout className="grid gap-6 md:grid-cols-2">
          {changes.length > 0 && (
            <PagePart id="date_changes">
              <Card>
                <CardHead title={t('purchasing.order.dateChanges')} />
                <CardContent>
                  <NamedList label={t('purchasing.order.dateChanges')}>
                    {changes.map((c) => (
                      <li key={c.id}>
                        <div className="font-medium">{c.from ?? '—'} → {c.to ?? '—'}</div>
                        <div>{c.reason}</div>
                        <div className="text-xs text-muted-foreground">{c.at ? formatDateTime(c.at, me.organization?.timezone) : ''}{c.by && ` · ${c.by.name}`}</div>
                      </li>
                    ))}
                  </NamedList>
                </CardContent>
              </Card>
            </PagePart>
          )}
          {followUps.length > 0 && (
            <PagePart id="follow_ups">
              <Card>
                <CardHead title={t('purchasing.order.followUps')} />
                <CardContent>
                  <NamedList label={t('purchasing.order.followUps')}>
                    {followUps.map((f) => (
                      <li key={f.id}>
                        <div>{f.note}</div>
                        <div className="text-xs text-muted-foreground">
                          {f.at ? formatDateTime(f.at, me.organization?.timezone) : ''}{f.by && ` · ${f.by.name}`}{f.next_follow_up_on && t('purchasing.order.nextFollowUp', { date: f.next_follow_up_on })}
                        </div>
                      </li>
                    ))}
                  </NamedList>
                </CardContent>
              </Card>
            </PagePart>
          )}
        </PageLayout>
      )}
      {tracking && <DeliveryActionDialog key={tracking} order={order} action={tracking} onClose={() => setTracking(null)} />}
      {emailing && <EmailOrderDialog order={order} onClose={() => setEmailing(false)} />}
      <ConfirmDialog
        open={confirm === 'approve'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t('purchasing.order.approveTitle', { number: order.number })}
        description={t('purchasing.order.approveDescription', { amount: formatMoney(order.total, order.currency), supplier: order.supplier?.name ?? t('purchasing.theSupplier') })}
        confirmLabel={t('purchasing.order.approve')}
        destructive={false}
        pending={approval.isPending}
        onConfirm={() => decide('approve')}
      />
      <ReasonDialog
        key={rejecting ? 'reject-open' : 'reject-closed'}
        open={rejecting}
        onOpenChange={setRejecting}
        title={t('purchasing.order.rejectTitle', { number: order.number })}
        description={t('purchasing.order.rejectDescription')}
        confirmLabel={t('purchasing.order.rejectConfirm')}
        pending={approval.isPending}
        error={rejectError}
        onConfirm={(reason) => decide('reject', reason)}
      />
      <ReasonDialog
        key={closing ? 'close-open' : 'close-closed'}
        open={closing}
        onOpenChange={setClosing}
        title={t('purchasing.order.closeTitle', { number: order.number })}
        description={t('purchasing.order.closeDescription')}
        confirmLabel={t('purchasing.order.closeShort')}
        max={200}
        hint={t('purchasing.order.closeHint')}
        pending={status.isPending}
        error={closeError}
        onConfirm={closeShort}
      />
      <ConfirmDialog
        open={confirm === 'place' || confirm === 'cancel'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t(confirm === 'place' ? 'purchasing.order.placeTitle' : 'purchasing.order.cancelTitle', { number: order.number })}
        description={t(confirm === 'place' ? 'purchasing.order.placeDescription' : 'purchasing.order.cancelDescription')}
        confirmLabel={t(confirm === 'place' ? 'purchasing.order.placeOrder' : 'purchasing.order.cancelOrder')}
        destructive={confirm === 'cancel'}
        pending={status.isPending}
        onConfirm={() =>
          (confirm === 'place' || confirm === 'cancel') && status.mutate({ id: order.id, action: confirm, idempotencyKey: actionKey.keyFor({ id: order.id, action: confirm }) }, {
            onSuccess: (o) => {
              actionKey.settle()
              toast.success(t('purchasing.order.isNow', { number: o.number, status: poStatusLabel(o.status).toLowerCase() }))
            },
            onError: (e) => {
              actionKey.settle(e)
              toast.error(errorMessage(e))
            },
            onSettled: () => setConfirm(null),
          })
        }
      />
    </PageLayout>
  )
}

function OrderForm({ order }: { order?: PurchaseOrder }) {
  const navigate = useNavigate()
  const me = useAuth()
  const { t } = useI18n()
  const save = useSavePurchaseOrderMutation()
  const status = usePurchaseOrderStatusMutation()
  const approval = usePurchaseOrderApprovalMutation()
  const submitKey = useIdempotencyKey()
  const cancelKey = useIdempotencyKey()
  const [confirmCancel, setConfirmCancel] = useState(false)
  // UX-SU-04: "New purchase order" on a supplier page starts with that supplier.
  const [params] = useSearchParams()
  const newFor = params.get('supplier_id') ?? ''
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: order
      ? { supplier_id: order.supplier?.id ?? '', store_id: order.store?.id ?? '', order_date: order.order_date, expected_date: order.expected_date ?? '', notes: order.notes ?? '', lines: toFormLines(order) }
      : { supplier_id: newFor, store_id: '', order_date: today(), expected_date: '', notes: '', lines: [emptyLine()] },
  })
  const { errors, isDirty } = form.formState
  // UX-PU-01: leaving with unsaved lines asks first; the form's own navigation after saving does not.
  const leavingRef = useRef(false)
  useEffect(() => {
    if (isDirty) leavingRef.current = false
  }, [isDirty])
  const leave = (go: () => void) => {
    leavingRef.current = true
    form.reset(form.getValues())
    go()
  }

  const submit = (place: boolean) =>
    form.handleSubmit((values) =>
      save.mutate(
        {
          id: order?.id,
          input: {
            supplier_id: values.supplier_id, store_id: values.store_id, order_date: values.order_date,
            expected_date: values.expected_date || null, notes: values.notes.trim() || null,
            lines: values.lines.map((l) => toPurchaseApiLine(l, LINE_OPTIONS)),
          },
        },
        {
          onSuccess: (saved) => {
            const done = () => leave(() => navigate(`/purchasing/orders/${saved.id}`, { replace: true }))
            if (!place) {
              toast.success(t('purchasing.order.savedDraft', { number: saved.number }))
              return done()
            }
            // Submit: placed at once when within the auto-approve limit or pre-approved, else it waits for approval.
            const payload = { id: saved.id, action: 'submit' as const }
            approval.mutate({ ...payload, idempotencyKey: submitKey.keyFor(payload) }, {
              onSuccess: (o) => {
                submitKey.settle()
                toast.success(t(o.status === 'pending_approval' ? 'purchasing.order.submitted' : 'purchasing.order.placed', { number: o.number }))
                done()
              },
              onError: (e) => {
                submitKey.settle(e)
                toast.error(errorMessage(e))
              },
            })
          },
          onError: (error) => handleFormError(error, form.setError, ['supplier_id', 'store_id', 'order_date', 'expected_date', 'notes', 'lines'], { nested: true }),
        },
      ),
    )

  return (
    <PageForm errors={errors} onSubmit={(e) => void submit(false)(e)} noValidate className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <UnsavedGuard when={isDirty} leavingRef={leavingRef} />
      <PagePart id="header">
        <div className="flex items-center gap-2">
          <PageItem id="back"><Button asChild variant="ghost" size="icon" aria-label={t('purchasing.order.back')}><Link to="/purchasing/orders"><ArrowLeftIcon /></Link></Button></PageItem>
          <h1 className="font-heading text-2xl font-semibold tracking-tight"><PageTitle>{order ? t('purchasing.order.edit', { number: order.number }) : t('purchasing.order.new')}</PageTitle></h1>
          {order && <PageItem id="status"><Badge variant="outline">{poStatusLabel('draft')}</Badge></PageItem>}
          {order && isPreApproved(order) && <PageItem id="pre_approved">{(words) => <Badge variant="success" title={preApprovalTitle(order)}>{words(t('purchasing.order.preApproved'))}</Badge>}</PageItem>}
          {order && (
            <PageItem id="cancel_draft">
              {(words) => (
                <Button type="button" variant="ghost" className="ml-auto" onClick={() => setConfirmCancel(true)}>
                  <XCircleIcon data-icon="inline-start" /> {words(t('purchasing.order.cancelDraft'))}
                </Button>
              )}
            </PageItem>
          )}
        </div>
      </PagePart>
      {order && <PagePart id="notices"><OrderOrigin order={order} /></PagePart>}
      {/* UX-PU-05 */}
      <PagePart id="required_note">
        <PageItem id="text">{(words) => <p className="-mb-3 text-sm text-muted-foreground">{words(t('common.requiredNote'))}</p>}</PageItem>
      </PagePart>
      <PagePart id="details">
        <Card>
          <CardHead title={t('purchasing.order.card')} />
          <PageFields as={CardContent} className="grid gap-4 sm:grid-cols-2">
            <FormField name="supplier_id" required label={t('purchasing.order.supplier')} error={errors.supplier_id?.message}>
              {(label) => <Controller control={form.control} name="supplier_id" render={({ field }) => <SupplierSelect value={field.value || null} onChange={field.onChange} invalid={!!errors.supplier_id} aria-label={label} />} />}
            </FormField>
            {/* The select calls itself "Store"; with other words of a design it is called as its label. */}
            <FormField name="store_id" required label={t('purchasing.order.deliverToStore')} error={errors.store_id?.message}>
              {(label) => <Controller control={form.control} name="store_id" render={({ field }) => <StoreSelect value={field.value || null} onChange={field.onChange} invalid={!!errors.store_id} aria-label={label === t('purchasing.order.deliverToStore') ? undefined : label} />} />}
            </FormField>
            <FormField name="order_date" required label={t('purchasing.order.orderDate')} error={errors.order_date?.message}><Input type="date" {...form.register('order_date')} /></FormField>
            <FormField name="expected_date" label={t('purchasing.order.expectedDelivery')} error={errors.expected_date?.message}><Input type="date" {...form.register('expected_date')} /></FormField>
            <FormField name="notes" label={t('purchasing.order.notes')} error={errors.notes?.message} className="sm:col-span-2"><Textarea rows={2} {...form.register('notes')} /></FormField>
          </PageFields>
        </Card>
      </PagePart>
      <PagePart id="items">
        <Card>
          <CardHead title={t('purchasing.order.items')} />
          <CardContent>
            <LinesEditor control={form.control} register={form.register} setValue={form.setValue} errors={errors} config={{ ...LINE_OPTIONS, currency: me.organization?.base_currency }} />
            <PageItem id="totals"><LinesTotalsPreview control={form.control} currency={me.organization?.base_currency} /></PageItem>
            <div className="mt-3">
              <PurchaseOrderCatalogHints control={form.control} setValue={form.setValue} initialSupplierId={order?.supplier?.id} />
            </div>
          </CardContent>
        </Card>
      </PagePart>
      <PagePart id="actions">
        <PageItems className="flex flex-wrap items-center justify-end gap-2">
          {order?.submit_requires_approval && order.submit_approval_level && order.submit_approval_level !== 'none' && (
            <PageItem id="submits_for"><p className="mr-auto text-sm text-muted-foreground">{t('purchasing.order.submitsFor', { level: APPROVAL_LEVEL[order.submit_approval_level].label.toLowerCase() })}</p></PageItem>
          )}
          <PageItem id="save_draft">
            {(words) => (
              <Button type="submit" variant="outline" disabled={save.isPending}>
                {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {words(t('purchasing.order.saveDraft'))}
              </Button>
            )}
          </PageItem>
          <PageItem id="save_submit">
            {(words) => (
              <Button type="button" disabled={save.isPending || approval.isPending} onClick={(e) => void submit(true)(e)}>
                <SendIcon data-icon="inline-start" /> {words(t('purchasing.order.saveSubmit'))}
              </Button>
            )}
          </PageItem>
        </PageItems>
      </PagePart>
      {order && (
        <ConfirmDialog
          open={confirmCancel}
          onOpenChange={setConfirmCancel}
          title={t('purchasing.order.cancelTitle', { number: order.number })}
          description={t('purchasing.order.cancelDraftDescription')}
          confirmLabel={t('purchasing.order.cancelDraft')}
          pending={status.isPending}
          onConfirm={() => status.mutate({ id: order.id, action: 'cancel', idempotencyKey: cancelKey.keyFor({ id: order.id, action: 'cancel' }) }, {
            onSuccess: () => { cancelKey.settle(); toast.success(t('purchasing.order.cancelled', { number: order.number })); leave(() => navigate('/purchasing/orders')) },
            onError: (e) => { cancelKey.settle(e); toast.error(errorMessage(e)) },
            onSettled: () => setConfirmCancel(false),
          })}
        />
      )}
    </PageForm>
  )
}

export function PurchaseOrderPage() {
  const { orderId } = useParams()
  const can = useCan()
  const { t } = useI18n()
  const { data, error, isPending, refetch } = usePurchaseOrderQuery(orderId)

  if (!orderId) return <OrderForm key="new" />
  if (isPending) return <PagePart id="lines"><LoadingState rows={6} label={t('purchasing.order.loading')} /></PagePart>
  // Only without data: a failed background refetch keeps the open form (and what was typed).
  if (!data) return <PagePart id="lines"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>

  return data.status === 'draft' && can('purchases.manage') ? <OrderForm key={data.id} order={data} /> : <OrderView order={data} />
}

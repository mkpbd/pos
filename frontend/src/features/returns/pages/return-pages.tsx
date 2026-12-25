import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeftIcon, CheckIcon, Loader2Icon, PencilIcon, PlusIcon, Trash2Icon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { InDesignOrder, PageFields, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import { CreditNoteDialog, type IssuedCreditNote } from '@/features/returns/components/credit-note-dialog'
import { RefundsEditor } from '@/features/returns/components/refunds-editor'
import { defaultRefunds, refundsProblem, toRefundInput, type RefundRow } from '@/features/returns/refunds'
import {
  isRetryable,
  useApproveReturnMutation,
  useCreateReturnMutation,
  useDeleteReturnReasonMutation,
  useIdempotencyKey,
  usePreviewReturnMutation,
  useRejectReturnMutation,
  useReturnQuery,
  useReturnReasonsQuery,
  useReturnsQuery,
  useSaveReturnReasonMutation,
  type ReturnLineInput,
  type ReturnPreview,
  type ReturnReason,
  type ReturnStatus,
  type Settlement,
  returnsListQuery,
} from '@/features/returns/api'
import { RETURN_STATUS, returnableQuantity } from '@/features/returns/status'
import { lineLabel, useSaleQuery, type SaleLine } from '@/features/sales/api'
import { localPaymentRowLabel } from '@/features/sales/payment-label'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { fieldErrorMap } from '@/lib/forms'
import { compareDecimal, decimalPattern, isZeroDecimal, trimDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { pageFrom, useBackTo, useListState, useUrlFilters } from '@/lib/use-url-filters'

const QTY_PATTERN = decimalPattern(3)

function SettlementSummary({ settlement, currency }: { settlement: Settlement; currency: string }) {
  const { t, money } = useI18n()
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm" aria-label={t('returns.settlement')}>
      {!isZeroDecimal(settlement.credit) && (
        <>
          <dt className="text-muted-foreground">{t('returns.settlement.credit')}</dt>
          <dd className="text-right font-mono">{money(settlement.credit, currency)}</dd>
        </>
      )}
      <dt className="font-medium">{t('returns.settlement.refundDue')}</dt>
      <dd className="text-right font-mono font-semibold" data-testid="refund-due">{money(settlement.refund_due, currency)}</dd>
    </dl>
  )
}

// ── Returns list + reasons ───────────────────────────────────────────────────

function ReasonsTab({ canManage }: { canManage: boolean }) {
  const { t } = useI18n()
  const reasons = useReturnReasonsQuery()
  const save = useSaveReturnReasonMutation()
  const remove = useDeleteReturnReasonMutation()
  const [editing, setEditing] = useState<ReturnReason | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<ReturnReason | null>(null)
  const [name, setName] = useState('')
  const [restock, setRestock] = useState(true)
  const [active, setActive] = useState(true)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const open = (r: ReturnReason | null) => {
    setName(r?.name ?? '')
    setRestock(r?.restock_by_default ?? true)
    setActive(r?.is_active ?? true)
    setErrors({})
    setEditing(r)
  }

  return (
    <div className="flex flex-col gap-4">
      {canManage && <PageItem id="create">{(words) => <Button variant="outline" className="self-start" onClick={() => open(null)}><PlusIcon data-icon="inline-start" /> {words(t('returns.reasons.new'))}</Button>}</PageItem>}
      {reasons.isPending ? (
        <LoadingState rows={3} label={t('returns.reasons.loading')} />
      ) : reasons.error ? (
        <ErrorState error={reasons.error} onRetry={() => reasons.refetch()} />
      ) : reasons.data.length === 0 ? (
        <EmptyState title={t('returns.reasons.empty')} />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead column="reason">{t('returns.reasons.col.reason')}</TableHead>
                <TableHead column="restock">{t('returns.reasons.col.restock')}</TableHead>
                <TableHead column="status">{t('returns.reasons.col.status')}</TableHead>
                {canManage && <TableHead column="actions"><span className="sr-only">{t('returns.reasons.col.actions')}</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {reasons.data.map((r) => (
                <TableRow key={r.id}>
                  <TableCell column="reason" className="font-medium">{r.name}</TableCell>
                  <TableCell column="restock" className="text-sm">{r.restock_by_default ? t('returns.reasons.restockYes') : t('returns.reasons.restockNo')}</TableCell>
                  <TableCell column="status"><Badge variant={r.is_active ? 'success' : 'outline'}>{r.is_active ? t('returns.reasons.active') : t('returns.reasons.inactive')}</Badge></TableCell>
                  {canManage && (
                    <TableCell column="actions" className="text-right">
                      <Button variant="ghost" size="icon-sm" aria-label={t('returns.reasons.edit', { name: r.name })} onClick={() => open(r)}><PencilIcon /></Button>
                      <Button variant="ghost" size="icon-sm" aria-label={t('returns.reasons.delete', { name: r.name })} onClick={() => setDeleting(r)}><Trash2Icon /></Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={editing !== undefined} onOpenChange={(o) => { if (!o && !save.isPending) setEditing(undefined) }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing ? t('returns.reasons.edit', { name: editing.name }) : t('returns.reasons.newTitle')}</DialogTitle></DialogHeader>
          <form
            id="reason-form"
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              save.mutate({ id: editing?.id, input: { name: name.trim(), restock_by_default: restock, is_active: active } }, {
                onSuccess: (r) => { toast.success(t('returns.reasons.saved', { name: r.name })); setEditing(undefined) },
                onError: (err) => setErrors(fieldErrorMap(err)),
              })
            }}
          >
            <FormField label={t('returns.reasons.name')} error={errors.name}>
              <Input autoFocus maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('returns.reasons.namePlaceholder')} />
            </FormField>
            <div className="flex items-center gap-2">
              <Switch id="reason-restock" checked={restock} onCheckedChange={setRestock} />
              <Label htmlFor="reason-restock" className="font-normal">{t('returns.reasons.restockDefault')}</Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch id="reason-active" checked={active} onCheckedChange={setActive} />
              <Label htmlFor="reason-active" className="font-normal">{t('returns.reasons.active')}</Label>
            </div>
            {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(undefined)} disabled={save.isPending}>{t('common.cancel')}</Button>
            <Button type="submit" form="reason-form" disabled={save.isPending || !name.trim()}>{t('common.save')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('returns.reasons.deleteTitle', { name: deleting?.name ?? '' })}
        description={t('returns.reasons.deleteDescription')}
        confirmLabel={t('returns.reasons.deleteConfirm')}
        destructive
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id, { onSuccess: () => toast.success(t('returns.reasons.deleted', { name: deleting.name })), onError: (e) => toast.error(errorMessage(e)), onSettled: () => setDeleting(null) })}
      />
    </div>
  )
}

export function ReturnsPage() {
  const can = useCan()
  const { t, money, dateTime } = useI18n()
  // PS-02: search, status and page live in the URL, so Back from a return keeps them.
  const [params, setFilters] = useUrlFilters({ search: '', status: 'all', page: '1' })
  const { search } = params
  const status = params.status as ReturnStatus | 'all'
  const page = pageFrom(params.page)
  const setPage = (next: number) => setFilters({ page: String(next) })
  const listState = useListState()
  const term = useDebouncedValue(search.trim())
  const filters = { search: term || undefined, status: status === 'all' ? undefined : status }
  const { data, error, isPending, refetch } = useReturnsQuery({ page, ...filters })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('returns.title')}
        description={t('returns.description')}
        actions={<PageItem id="export"><ExportMenu list="saleReturns" title={t('returns.export')} query={returnsListQuery(filters)} disabled={!data?.items.length} /></PageItem>}
      />
      <Tabs defaultValue="returns">
        <PagePart id="tabs">
          <TabsList>
            <InDesignOrder>
              <PageItem id="returns">{(words) => <TabsTrigger value="returns">{words(t('returns.tab.returns'))}</TabsTrigger>}</PageItem>
              <PageItem id="reasons">{(words) => <TabsTrigger value="reasons">{words(t('returns.tab.reasons'))}</TabsTrigger>}</PageItem>
            </InDesignOrder>
          </TabsList>
        </PagePart>
        <TabsContent value="returns" className="flex flex-col gap-4 pt-4">
          <PagePart id="filters">
            <PageItems className="flex flex-wrap items-center gap-3">
              <PageItem id="search">
                {(words) => <Input aria-label={words(t('returns.search'))} placeholder={words(t('returns.searchPlaceholder'))} className="max-w-xs" value={search} onChange={(e) => setFilters({ search: e.target.value, page: '1' })} />}
              </PageItem>
              <PageItem id="status">
                <Select value={status} onValueChange={(v) => setFilters({ status: v, page: '1' })}>
                  <SelectTrigger className="w-48" aria-label={t('returns.filterStatus')}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('returns.filter.all')}</SelectItem>
                    {(Object.keys(RETURN_STATUS) as ReturnStatus[]).map((s) => <SelectItem key={s} value={s}>{t(RETURN_STATUS[s].label)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </PageItem>
            </PageItems>
          </PagePart>
          <PagePart id="table">
            {isPending ? (
              <LoadingState rows={5} label={t('returns.loading')} />
            ) : error ? (
              <ErrorState error={error} onRetry={() => refetch()} />
            ) : data.items.length === 0 ? (
              <EmptyState title={t('returns.empty')} />
            ) : (
              <>
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead column="return">{t('returns.col.return')}</TableHead>
                        <TableHead column="invoice">{t('returns.col.invoice')}</TableHead>
                        <TableHead column="customer" className="hidden md:table-cell">{t('returns.col.customer')}</TableHead>
                        <TableHead column="requested" className="hidden lg:table-cell">{t('returns.col.requested')}</TableHead>
                        <TableHead column="total" className="text-right">{t('returns.col.total')}</TableHead>
                        <TableHead column="status">{t('returns.col.status')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.items.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell column="return">
                            <Link to={`/returns/${r.id}`} state={listState} className="font-mono text-sm underline-offset-4 hover:underline">{r.number}</Link>
                            {r.exchange_sale_number && <Badge variant="info" className="ml-2" title={t('returns.exchangedFor', { number: r.exchange_sale_number })}>{t('returns.exchange')}</Badge>}
                          </TableCell>
                          <TableCell column="invoice" className="font-mono text-sm">{r.sale.number ?? '—'}</TableCell>
                          <TableCell column="customer" className="hidden text-sm md:table-cell">{r.customer?.name ?? t('returns.walkIn')}</TableCell>
                          <TableCell column="requested" className="hidden text-sm lg:table-cell">{dateTime(r.requested_at)}<div className="text-xs text-muted-foreground">{r.requested_by?.name}</div></TableCell>
                          <TableCell column="total" className="text-right font-mono">{money(r.total, r.currency)}</TableCell>
                          <TableCell column="status"><Badge variant={RETURN_STATUS[r.status].variant}>{t(RETURN_STATUS[r.status].label)}</Badge></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={setPage} /></PagePart>
              </>
            )}
          </PagePart>
        </TabsContent>
        <TabsContent value="reasons" className="pt-4">
          <PagePart id="reasons"><ReasonsTab canManage={can('returns.manage')} /></PagePart>
        </TabsContent>
      </Tabs>
    </div>
  )
}

// ── Return document: approve / reject ────────────────────────────────────────

export function ReturnPage() {
  const { returnId } = useParams()
  const can = useCan()
  const i18n = useI18n()
  const { t, money, dateTime } = i18n
  const { data: ret, error, isPending, refetch } = useReturnQuery(returnId)
  const approve = useApproveReturnMutation()
  const reject = useRejectReturnMutation()
  const idempotency = useIdempotencyKey()
  const backTo = useBackTo('/returns')
  const [approving, setApproving] = useState(false)
  const [rows, setRows] = useState<RefundRow[]>([])
  const [refundErrors, setRefundErrors] = useState<Record<string, string>>({})
  const [rejecting, setRejecting] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  const [creditNote, setCreditNote] = useState<IssuedCreditNote | null>(null)

  if (isPending) return <PagePart id="lines"><LoadingState rows={6} label={t('returns.detail.loading')} /></PagePart>
  if (error) return <PagePart id="lines"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>

  const c = ret.currency
  const pending = ret.status === 'pending'
  const settlement = ret.settlement
  const exchange = ret.exchange_sale
  const problem = settlement ? refundsProblem(rows, settlement, c) : null

  const startApproval = () => {
    if (!settlement) return
    setRows(defaultRefunds(settlement))
    setRefundErrors({})
    setApproving(true)
  }

  const submitApproval = () => {
    if (!settlement || problem) return
    const refunds = toRefundInput(rows)
    approve.mutate({ id: ret.id, refunds, idempotencyKey: idempotency.keyFor({ id: ret.id, refunds }) }, {
      onSuccess: (r) => {
        idempotency.settle()
        toast.success(t('returns.approve.done', { number: r.number }))
        setApproving(false)
        if (r.credit_note) setCreditNote({ ...r.credit_note, currency: r.currency, returnNumber: r.number, customerName: r.customer?.name ?? null })
      },
      onError: (err) => {
        idempotency.settle(err)
        if (err instanceof ApiError && err.code === 'RETURN_ALREADY_DECIDED') setApproving(false)
        setRefundErrors(fieldErrorMap(err))
      },
    })
  }

  return (
    <PageLayout className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PagePart id="header">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <PageItem id="back"><Button asChild variant="ghost" size="icon" aria-label={t('returns.detail.back')}><Link to={backTo}><ArrowLeftIcon /></Link></Button></PageItem>
            <h1 className="font-heading text-2xl font-semibold tracking-tight">{ret.number}</h1>
            <PageItem id="status"><Badge variant={RETURN_STATUS[ret.status].variant}>{t(RETURN_STATUS[ret.status].label)}</Badge></PageItem>
            {exchange && <PageItem id="exchange">{(words) => <Badge variant="info">{words(t('returns.exchange'))}</Badge>}</PageItem>}
          </div>
          {pending && can('returns.approve') && (
            <PageItems className="flex gap-2">
              <PageItem id="reject">{(words) => <Button variant="outline" onClick={() => { setRejectReason(''); setRejecting(true) }}><XIcon data-icon="inline-start" /> {words(t('returns.detail.reject'))}</Button>}</PageItem>
              <PageItem id="approve">{(words) => <Button onClick={startApproval}><CheckIcon data-icon="inline-start" /> {words(t('returns.detail.approve'))}</Button>}</PageItem>
            </PageItems>
          )}
        </div>
      </PagePart>

      <PagePart id="details">
        <Card>
          <PageFields as={CardContent} className="grid gap-3 text-sm sm:grid-cols-4">
            <PageItem id="invoice">{(words) => <div><span className="text-muted-foreground">{words(t('returns.detail.invoice'))}</span><div className="font-medium"><Link to={`/sales/${ret.sale.id}`} className="font-mono underline-offset-4 hover:underline">{ret.sale.number}</Link></div></div>}</PageItem>
            {/* POS1c: the sale this return paid in an exchange at the till. */}
            {exchange && (
              <PageItem id="exchanged_for">
                {(words) => (
                  <div>
                    <span className="text-muted-foreground">{words(t('returns.detail.exchangedFor'))}</span>
                    <div className="font-medium">
                      <Link to={`/sales/${exchange.id}`} className="font-mono underline-offset-4 hover:underline">{exchange.number}</Link>
                      <span className="text-muted-foreground"> · {money(exchange.total, ret.currency)}</span>
                    </div>
                  </div>
                )}
              </PageItem>
            )}
            <PageItem id="customer">{(words) => <div><span className="text-muted-foreground">{words(t('returns.detail.customer'))}</span><div className="font-medium">{ret.customer?.name ?? t('returns.walkIn')}</div></div>}</PageItem>
            <PageItem id="reason">{(words) => <div><span className="text-muted-foreground">{words(t('returns.detail.reason'))}</span><div className="font-medium">{ret.reason?.name ?? '—'}</div></div>}</PageItem>
            <PageItem id="store">{(words) => <div><span className="text-muted-foreground">{words(t('returns.detail.store'))}</span><div className="font-medium">{ret.store?.name} · {ret.branch?.name}</div></div>}</PageItem>
            <PageItem id="requested">{(words) => <div><span className="text-muted-foreground">{words(t('returns.detail.requested'))}</span><div className="font-medium">{t('returns.detail.by', { when: dateTime(ret.requested_at), name: ret.requested_by?.name ?? '—' })}</div></div>}</PageItem>
            {ret.decided_at && (
              <PageItem id="decided">
                <div className="sm:col-span-2"><span className="text-muted-foreground">{ret.status === 'rejected' ? t('returns.detail.rejected') : t('returns.detail.approved')}</span><div className="font-medium">{t('returns.detail.by', { when: dateTime(ret.decided_at), name: ret.decided_by?.name ?? '—' })}{ret.rejection_reason && `: ${ret.rejection_reason}`}</div></div>
              </PageItem>
            )}
            {ret.notes && <PageItem id="notes">{(words) => <div className="sm:col-span-4"><span className="text-muted-foreground">{words(t('returns.detail.notes'))}</span><div>{ret.notes}</div></div>}</PageItem>}
          </PageFields>
        </Card>
      </PagePart>

      <PagePart id="lines">
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead column="item">{t('returns.line.item')}</TableHead>
                <TableHead column="quantity" className="text-right">{t('returns.line.qty')}</TableHead>
                <TableHead column="stock">{t('returns.line.stock')}</TableHead>
                <TableHead column="tax" className="hidden text-right sm:table-cell">{t('returns.line.tax')}</TableHead>
                <TableHead column="amount" className="text-right">{t('returns.line.amount')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ret.lines.map((l) => (
                <TableRow key={l.id}>
                  <TableCell column="item">
                    <div className="font-medium">{l.variant_name ? `${l.product_name} — ${l.variant_name}` : l.product_name}</div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {l.sku}
                      {l.batches.map((b) => ` · ${b.batch_number ?? t('returns.line.noBatch')} (${trimDecimal(b.quantity)})`).join('')}
                      {l.serials.length > 0 && ` · ${t('returns.line.serials', { serials: l.serials.join(', ') })}`}
                    </div>
                  </TableCell>
                  <TableCell column="quantity" className="text-right">{trimDecimal(l.quantity)} {l.unit_code}</TableCell>
                  <TableCell column="stock" className="text-sm">{l.restock ? t('returns.line.backToStock') : t('returns.line.writtenOff')}</TableCell>
                  <TableCell column="tax" className="hidden text-right font-mono sm:table-cell">{money(l.tax_amount)}</TableCell>
                  <TableCell column="amount" className="text-right font-mono">{money(l.line_total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </PagePart>

      <PageLayout className="grid gap-6 md:grid-cols-2">
        <PagePart id="totals">
          <Card>
            <CardHead title={t('returns.totals.title')} />
            <CardContent>
              <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
                <InDesignOrder>
                  <PageItem id="subtotal">{(words) => <><dt className="text-muted-foreground">{words(t('returns.totals.subtotal'))}</dt><dd className="text-right font-mono">{money(ret.subtotal)}</dd></>}</PageItem>
                  <PageItem id="tax">{(words) => <><dt className="text-muted-foreground">{words(t('returns.totals.tax'))}</dt><dd className="text-right font-mono">{money(ret.tax_total)}</dd></>}</PageItem>
                  <PageItem id="total">{(words) => <><dt className="font-semibold">{words(t('returns.totals.total'))}</dt><dd className="text-right font-mono font-semibold">{money(ret.total, c)}</dd></>}</PageItem>
                  {ret.status === 'completed' && (
                    <>
                      <PageItem id="credited">{(words) => <><dt className="text-muted-foreground">{words(t('returns.totals.credited'))}</dt><dd className="text-right font-mono">{money(ret.credited_total)}</dd></>}</PageItem>
                      <PageItem id="refunded">{(words) => <><dt className="text-muted-foreground">{words(t('returns.totals.refunded'))}</dt><dd className="text-right font-mono">{money(ret.refunded_total)}</dd></>}</PageItem>
                    </>
                  )}
                </InDesignOrder>
              </dl>
            </CardContent>
          </Card>
        </PagePart>
        <PagePart id="refunds">
          <Card>
            <CardHeader><PageItem id="heading">{(words) => <CardTitle>{pending ? t('returns.refunds.ifApproved') : words(t('returns.refunds.title'))}</CardTitle>}</PageItem></CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              {/* One item, not marked inside: the approve window draws the same summary, and stands in no part. */}
              {pending && settlement && <PageItem id="settlement"><SettlementSummary settlement={settlement} currency={c} /></PageItem>}
              {!pending && ret.refunds.length === 0 && <p className="text-muted-foreground">{t('returns.refunds.none')}</p>}
              {ret.refunds.map((r, i) => {
                const row = localPaymentRowLabel(r, i18n)
                return (
                  <div key={i} className="flex justify-between gap-2">
                    <span>{row.label}{row.reference && <span className="text-muted-foreground"> · {row.reference}</span>}</span>
                    <span className="font-mono">{money(r.amount, c)}</span>
                  </div>
                )
              })}
            </CardContent>
          </Card>
        </PagePart>
      </PageLayout>

      <Dialog open={approving} onOpenChange={(o) => { if (!approve.isPending) setApproving(o) }}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('returns.approve.title', { number: ret.number })}</DialogTitle>
            <DialogDescription>{t('returns.approve.description')}</DialogDescription>
          </DialogHeader>
          {settlement && (
            <div className="flex flex-col gap-4">
              <SettlementSummary settlement={settlement} currency={c} />
              {!isZeroDecimal(settlement.refund_due) && <RefundsEditor settlement={settlement} currency={c} rows={rows} onChange={setRows} errors={refundErrors} disabled={approve.isPending} />}
              {refundErrors.form && <p role="alert" className="text-sm text-destructive">{refundErrors.form}</p>}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setApproving(false)} disabled={approve.isPending}>{t('common.cancel')}</Button>
            <Button onClick={submitApproval} disabled={approve.isPending || !!problem}>
              {approve.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t('returns.approve.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={rejecting} onOpenChange={(o) => { if (!reject.isPending) setRejecting(o) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('returns.reject.title', { number: ret.number })}</DialogTitle>
            <DialogDescription>{t('returns.reject.description')}</DialogDescription>
          </DialogHeader>
          <form
            id="reject-return-form"
            className="flex flex-col gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              if (!rejectReason.trim()) return
              reject.mutate({ id: ret.id, reason: rejectReason.trim() }, {
                onSuccess: (r) => { toast.success(t('returns.reject.done', { number: r.number })); setRejecting(false) },
                onError: (err) => toast.error(errorMessage(err)),
              })
            }}
          >
            <Label htmlFor="reject-reason">{t('returns.reject.reason')}</Label>
            <Input id="reject-reason" autoFocus maxLength={255} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder={t('returns.reject.placeholder')} />
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(false)}>{t('returns.reject.keep')}</Button>
            <Button type="submit" form="reject-return-form" variant="destructive" disabled={!rejectReason.trim() || reject.isPending}>{t('returns.reject.submit')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CreditNoteDialog note={creditNote} onDone={() => setCreditNote(null)} />
    </PageLayout>
  )
}

// ── New return against an invoice ────────────────────────────────────────────

/** `restock` undefined = follow the reason's default. */
type LineDraft = { quantity: string; restock?: boolean; serials: string[] }

export function NewReturnPage() {
  const { saleId } = useParams()
  const navigate = useNavigate()
  const { t, money, dateTime } = useI18n()
  const { data: sale, error, isPending, refetch } = useSaleQuery(saleId)
  const reasons = useReturnReasonsQuery()
  const preview = usePreviewReturnMutation()
  const create = useCreateReturnMutation()
  const idempotency = useIdempotencyKey()
  const [drafts, setDrafts] = useState<Record<string, LineDraft>>({})
  const [reasonId, setReasonId] = useState<string>('none')
  const [notes, setNotes] = useState('')
  const [previewed, setPreviewed] = useState<{ fingerprint: string; result: ReturnPreview } | null>(null)
  const [rows, setRows] = useState<RefundRow[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [creditNote, setCreditNote] = useState<{ note: IssuedCreditNote; returnId: string } | null>(null)
  // UX-PS-03: set once the return is saved, so its own navigation is not asked about.
  const leavingRef = useRef(false)

  const activeReasons = (reasons.data ?? []).filter((r) => r.is_active)
  const reason = activeReasons.find((r) => r.id === reasonId)
  const restockDefault = reason?.restock_by_default ?? true

  const draftFor = (line: SaleLine): LineDraft => drafts[line.id] ?? { quantity: '', serials: [] }
  const restockOf = (d: LineDraft) => d.restock ?? restockDefault
  // A changed reason resets every line to its restock default.
  const chooseReason = (id: string) => {
    setReasonId(id)
    setDrafts((ds) => Object.fromEntries(Object.entries(ds).map(([k, d]) => [k, { ...d, restock: undefined }])))
  }
  const update = (line: SaleLine, patch: Partial<LineDraft>) => setDrafts((ds) => ({ ...ds, [line.id]: { ...draftFor(line), ...patch } }))
  // UX-PS-03: a chosen quantity, serial or note is work the cashier would lose by leaving.
  const dirty = notes.trim() !== '' || Object.values(drafts).some((d) => d.quantity.trim() !== '' || d.serials.length > 0)

  if (isPending) return <LoadingState rows={6} label={t('returns.new.loading')} />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />

  const lines: ReturnLineInput[] = sale.lines.flatMap((l) => {
    const d = drafts[l.id]
    if (!d) return []
    const restock = d.restock ?? restockDefault
    if (l.serials.length > 0) return d.serials.length > 0 ? [{ sale_line_id: l.id, quantity: String(d.serials.length), restock, serials: d.serials }] : []
    const qty = d.quantity.trim()
    return qty !== '' && QTY_PATTERN.test(qty) && !isZeroDecimal(qty) ? [{ sale_line_id: l.id, quantity: qty, restock }] : []
  })
  const c = sale.currency
  const lineProblem = sale.lines.find((l) => {
    const d = drafts[l.id]
    if (!d || l.serials.length > 0 || d.quantity.trim() === '') return false
    return !QTY_PATTERN.test(d.quantity.trim()) || compareDecimal(d.quantity.trim(), returnableQuantity(l)) > 0
  })
  const input = { sale_id: sale.id, return_reason_id: reason?.id ?? null, notes: notes.trim() || null, lines }
  const fingerprint = JSON.stringify(input)
  const current = previewed?.fingerprint === fingerprint ? previewed.result : null
  const refundProblem = current?.completes_immediately && !isZeroDecimal(current.settlement.refund_due) ? refundsProblem(rows, current.settlement, c) : null

  if (sale.status === 'cancelled') {
    return <ErrorState title={t('returns.new.cannot')} error={new Error(t('returns.new.cancelled', { number: sale.number }))} />
  }

  /**
   * UX-PS-04: fills every line with what can still be returned (all serials not yet returned); the
   * cashier lowers any line after. A serial line with some units awaiting another return is left to
   * the cashier, who knows which serials came back. The server checks the quantities again.
   */
  const fillable = sale.lines.flatMap((l): [string, Partial<LineDraft>][] => {
    const returnable = returnableQuantity(l)
    if (compareDecimal(returnable, '0') <= 0 || returnable.startsWith('-')) return []
    if (l.serials.length === 0) return [[l.id, { quantity: trimDecimal(returnable) }]]
    const free = l.serials.filter((s) => !l.returned_serials.includes(s))
    return compareDecimal(String(free.length), returnable) === 0 ? [[l.id, { serials: free }]] : []
  })
  const returnAll = () => setDrafts((ds) => ({
    ...ds,
    ...Object.fromEntries(fillable.map(([id, patch]) => [id, { ...(ds[id] ?? { quantity: '', serials: [] }), ...patch }])),
  }))

  const runPreview = () => {
    setErrors({})
    preview.mutate(input, {
      onSuccess: (result) => {
        setPreviewed({ fingerprint, result })
        setRows(result.completes_immediately ? defaultRefunds(result.settlement) : [])
      },
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  const submit = () => {
    if (!current || refundProblem) return
    const body = { ...input, ...(current.completes_immediately ? { refunds: toRefundInput(rows) } : {}) }
    create.mutate({ input: body, idempotencyKey: idempotency.keyFor(body) }, {
      onSuccess: (r) => {
        leavingRef.current = true
        idempotency.settle()
        toast.success(r.status === 'completed' ? t('returns.new.completed', { number: r.number }) : t('returns.new.sent', { number: r.number }))
        // POS1b: a credit note code is shown once, before leaving for the return document.
        if (r.credit_note) setCreditNote({ note: { ...r.credit_note, currency: r.currency, returnNumber: r.number, customerName: r.customer?.name ?? null }, returnId: r.id })
        else navigate(`/returns/${r.id}`)
      },
      onError: (err) => {
        idempotency.settle(err)
        setErrors(fieldErrorMap(err))
        if (isRetryable(err)) toast.message(t('returns.new.retry'))
      },
    })
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label={t('returns.new.back')}><Link to={`/sales/${sale.id}`}><ArrowLeftIcon /></Link></Button>
        <PageHeader title={t('returns.new.title', { number: sale.number })} description={t('returns.new.subtitle', { customer: sale.customer?.name ?? t('returns.walkIn'), when: dateTime(sale.sold_at) })} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label={t('returns.new.reason')} error={errors.return_reason_id}>
          <Select value={reasonId} onValueChange={chooseReason}>
            <SelectTrigger className="w-full" aria-label={t('returns.new.reasonLabel')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{t('returns.new.noReason')}</SelectItem>
              {activeReasons.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label={t('returns.new.notes')} error={errors.notes}>
          <Textarea rows={1} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </FormField>
      </div>

      <div className="-mb-3 flex justify-end">
        <Button type="button" variant="outline" size="sm" disabled={fillable.length === 0} onClick={returnAll}>{t('returns.new.returnAll')}</Button>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('returns.new.col.item')}</TableHead>
              <TableHead className="text-right">{t('returns.new.col.sold')}</TableHead>
              <TableHead className="text-right">{t('returns.new.col.returnable')}</TableHead>
              <TableHead className="w-48">{t('returns.new.col.return')}</TableHead>
              <TableHead>{t('returns.new.col.backToStock')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sale.lines.map((l, i) => {
              const returnable = returnableQuantity(l)
              const d = draftFor(l)
              const freeSerials = l.serials.filter((s) => !l.returned_serials.includes(s))
              const over = d.quantity.trim() !== '' && (!QTY_PATTERN.test(d.quantity.trim()) || compareDecimal(d.quantity.trim(), returnable) > 0)
              const lineIndex = lines.findIndex((x) => x.sale_line_id === l.id)
              const serverError = lineIndex >= 0 ? errors[`lines.${lineIndex}.quantity`] ?? errors[`lines.${lineIndex}.serials`] : undefined
              return (
                <TableRow key={l.id}>
                  <TableCell>
                    <div className="font-medium">{lineLabel(l)}</div>
                    <div className="font-mono text-xs text-muted-foreground">{l.sku} · {money(l.line_total)}</div>
                    {!isZeroDecimal(l.pending_return_quantity) && <div className="text-xs text-muted-foreground">{t('returns.new.awaiting', { quantity: trimDecimal(l.pending_return_quantity) })}</div>}
                  </TableCell>
                  <TableCell className="text-right">{trimDecimal(l.quantity)} {l.unit_code}</TableCell>
                  <TableCell className="text-right">{trimDecimal(returnable)}</TableCell>
                  <TableCell>
                    {compareDecimal(returnable, '0') <= 0 || returnable.startsWith('-') ? (
                      <span className="text-sm text-muted-foreground">{t('returns.new.nothingLeft')}</span>
                    ) : l.serials.length > 0 ? (
                      <div className="flex flex-col gap-1" role="group" aria-label={t('returns.new.serialsFor', { name: lineLabel(l) })}>
                        {freeSerials.map((s) => (
                          <label key={s} className="flex items-center gap-2 font-mono text-xs">
                            <Checkbox checked={d.serials.includes(s)} onCheckedChange={(v) => update(l, { serials: v ? [...d.serials, s] : d.serials.filter((x) => x !== s) })} />
                            {s}
                          </label>
                        ))}
                      </div>
                    ) : (
                      <Input
                        aria-label={t('returns.new.quantityOf', { n: i + 1 })}
                        aria-invalid={over || serverError ? true : undefined}
                        inputMode="decimal"
                        className="text-right font-mono"
                        placeholder="0"
                        value={d.quantity}
                        onChange={(e) => update(l, { quantity: e.target.value })}
                      />
                    )}
                    {over && <p className="text-xs text-destructive">{t('returns.new.atMost', { quantity: trimDecimal(returnable) })}</p>}
                    {serverError && <p className="text-xs text-destructive">{serverError}</p>}
                  </TableCell>
                  <TableCell>
                    <Switch aria-label={t('returns.new.backToStockOf', { n: i + 1 })} checked={restockOf(d)} onCheckedChange={(v) => update(l, { restock: v })} />
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>

      {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
      {errors.lines && <p role="alert" className="text-sm text-destructive">{errors.lines}</p>}

      {current ? (
        <Card>
          <CardHeader><CardTitle>{t('returns.new.value')}</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-4">
            <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
              {current.lines.map((l) => (
                <div key={l.sale_line_id} className="contents">
                  <dt className="text-muted-foreground">{l.product_name} × {trimDecimal(l.quantity)}</dt>
                  <dd className="text-right font-mono">{money(l.line_total)}</dd>
                </div>
              ))}
              <dt className="font-semibold">{t('returns.new.total')}</dt><dd className="text-right font-mono font-semibold" data-testid="return-total">{money(current.total, c)}</dd>
            </dl>
            <SettlementSummary settlement={current.settlement} currency={c} />
            {current.completes_immediately ? (
              !isZeroDecimal(current.settlement.refund_due) && <RefundsEditor settlement={current.settlement} currency={c} rows={rows} onChange={setRows} errors={errors} disabled={create.isPending} />
            ) : (
              <p className="text-sm text-muted-foreground">{t('returns.new.waits')}</p>
            )}
            <div className="flex justify-end gap-2">
              <Button onClick={submit} disabled={create.isPending || !!refundProblem}>
                {create.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {current.completes_immediately ? t('returns.new.complete') : t('returns.new.sendForApproval')}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="flex justify-end">
          <Button onClick={runPreview} disabled={lines.length === 0 || !!lineProblem || preview.isPending}>
            {preview.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('returns.new.calculate')}
          </Button>
        </div>
      )}
      <CreditNoteDialog note={creditNote?.note ?? null} onDone={() => creditNote && navigate(`/returns/${creditNote.returnId}`)} />
      <UnsavedGuard when={dirty} leavingRef={leavingRef} />
    </div>
  )
}

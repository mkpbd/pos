import { useRef, useState, type BaseSyntheticEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeftIcon, ArrowRightIcon, BanIcon, InboxIcon, Loader2Icon, PackageCheckIcon, PlusIcon, TruckIcon, XCircleIcon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { CardHead } from '@/components/common/card-head'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { emptyLine } from '@/components/common/line-values'
import { LinesEditor } from '@/components/common/lines-editor'
import { ExportMenu } from '@/components/common/export-menu'
import { PageTitle } from '@/components/common/page-head'
import { PageHeader } from '@/components/common/page-header'
import { PageFields, PageForm, PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PdfButton } from '@/components/common/pdf-button'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { StoreSelect } from '@/components/common/store-select'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import {
  transferChallanPath,
  useCompleteTransferMutation,
  useDispatchTransferMutation,
  useRequestTransferMutation,
  useTransferQuery,
  useTransferSourceStoresQuery,
  useTransfersQuery,
  variantLabel,
  type Transfer,
  type TransferStatus,
  type UserRef,
} from '@/features/inventory/api'
import { DispatchRequestDialog, ReceiveTransferDialog } from '@/features/inventory/components/transfer-dialogs'
import { transferPickListPath, transferPutAwayPath } from '@/features/inventory/locations-api'
import { ReasonDialog } from '@/features/procurement/components/shared'
import { formatDateTime } from '@/features/web-orders/orders'
import { errorMessage } from '@/i18n/api-errors'
import { enumLabel } from '@/i18n/labels'
import type { AdminTranslate } from '@/i18n/types'
import { useI18n, useT } from '@/i18n/use-i18n'
import { isZeroDecimal, trimDecimal } from '@/lib/money'
import { BatchLink } from '@/features/inventory/components/batch-link'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { INVENTORY_TABS } from '@/features/inventory/sections'
import { useListFilters } from '@/features/purchasing/list-filters'
import { handleLinesError, linesSchema, toApiLine } from '@/features/inventory/lines'

const STATUS: Record<TransferStatus, { label: string; variant: 'info' | 'success' | 'destructive' | 'warning' | 'secondary' }> = {
  requested: { label: 'Requested', variant: 'warning' },
  in_transit: { label: 'In transit', variant: 'info' },
  received: { label: 'Received', variant: 'success' },
  cancelled: { label: 'Cancelled', variant: 'destructive' },
  rejected: { label: 'Rejected', variant: 'secondary' },
}

const statusLabel = (tr: AdminTranslate, status: TransferStatus) => enumLabel(tr, 'inventory.transfers.status', status, STATUS[status].label)

/** Cancelling a request moves nothing; cancelling a dispatched transfer puts the goods back. */
const cancelDescription = (tr: AdminTranslate, t: Transfer | undefined) =>
  t?.status === 'requested' ? tr('inventory.transfers.cancelRequestDescription') : tr('inventory.transfers.cancelDescription', { store: t?.from_store?.name ?? '' })

export function TransfersPage() {
  const { t: tr, dateTime } = useI18n()
  const can = useCan()
  // UX-IN-04: status, direction and page live in the URL, so Back from a transfer keeps them.
  const filters = useListFilters(['status', 'direction'] as const)
  const [confirm, setConfirm] = useState<{ transfer: Transfer; action: 'receive' | 'cancel' } | null>(null)
  const complete = useCompleteTransferMutation()
  const { data, error, isPending, refetch } = useTransfersQuery({ page: filters.page, ...filters.query })
  const canTransfer = can('inventory.transfer')

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={tr('inventory.title')}
        description={tr('inventory.transfers.description')}
        actions={
          <>
            <PageItem id="export"><ExportMenu list="transfers" title={tr('inventory.export.transfers')} query={filters.query} disabled={!data?.items.length} /></PageItem>
            {canTransfer && <PageItem id="request_stock">{(words) => <Button asChild variant="outline"><Link to="/inventory/transfers/request"><InboxIcon data-icon="inline-start" /> {words(tr('inventory.transfers.requestStock'))}</Link></Button>}</PageItem>}
            {canTransfer && <PageItem id="create">{(words) => <Button asChild><Link to="/inventory/transfers/new"><PlusIcon data-icon="inline-start" /> {words(tr('inventory.newTransfer'))}</Link></Button>}</PageItem>}
          </>
        }
      />
      <SectionTabs tabs={INVENTORY_TABS} label={tr('inventory.sections')} />
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-center gap-3">
          <PageItem id="status">
            <Select value={filters.values.status || 'all'} onValueChange={(v) => filters.set({ status: v === 'all' ? '' : v })}>
              <SelectTrigger className="w-44" aria-label={tr('inventory.filterStatus')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{tr('inventory.transfers.all')}</SelectItem>
                {(Object.keys(STATUS) as TransferStatus[]).map((s) => <SelectItem key={s} value={s}>{statusLabel(tr, s)}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="direction">
            <Select value={filters.values.direction || 'all'} onValueChange={(v) => filters.set({ direction: v === 'all' ? '' : v })}>
              <SelectTrigger className="w-52" aria-label={tr('inventory.transfers.direction')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{tr('inventory.transfers.direction.all')}</SelectItem>
                <SelectItem value="incoming">{tr('inventory.transfers.direction.incoming')}</SelectItem>
                <SelectItem value="outgoing">{tr('inventory.transfers.direction.outgoing')}</SelectItem>
              </SelectContent>
            </Select>
          </PageItem>
        </PageItems>
      </PagePart>

      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={5} label={tr('inventory.transfers.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          filters.filtered
            ? <EmptyState title={tr('purchasing.filter.noMatch')} action={<Button variant="outline" onClick={filters.clear}>{tr('purchasing.filter.clear')}</Button>} />
            : <EmptyState title={tr('inventory.transfers.empty')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="number">{tr('inventory.col.number')}</TableHead>
                    <TableHead column="route">{tr('inventory.transfers.route')}</TableHead>
                    <TableHead column="status">{tr('inventory.col.status')}</TableHead>
                    <TableHead column="dispatched" className="hidden md:table-cell">{tr('inventory.transfers.dispatched')}</TableHead>
                    <TableHead column="actions" className="w-48"><span className="sr-only">{tr('inventory.actions')}</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell column="number" className="font-mono text-sm"><Link to={`/inventory/transfers/${t.id}`} className="underline-offset-4 hover:underline">{t.number}</Link><div className="text-xs text-muted-foreground">{tr('inventory.transfers.linesCount', { count: t.lines_count ?? '' })}</div></TableCell>
                      <TableCell column="route" className="text-sm">
                        <span className="inline-flex items-center gap-1">{t.from_store?.name} <ArrowRightIcon className="size-3" aria-label={tr('inventory.transfers.to')} /> {t.to_store?.name}</span>
                        <div className="text-xs text-muted-foreground">{t.from_store?.branch_name} → {t.to_store?.branch_name}</div>
                      </TableCell>
                      <TableCell column="status">
                        <div className="flex flex-wrap gap-1">
                          <Badge variant={STATUS[t.status].variant}>{statusLabel(tr, t.status)}</Badge>
                          {t.has_discrepancy && <Badge variant="warning">{tr('inventory.transfers.discrepancy')}</Badge>}
                        </div>
                      </TableCell>
                      <TableCell column="dispatched" className="hidden text-sm text-muted-foreground md:table-cell">{t.dispatched_at ? dateTime(t.dispatched_at) : '—'}</TableCell>
                      <TableCell column="actions" className="text-right">
                        {canTransfer && t.can_receive && <Button size="sm" onClick={() => setConfirm({ transfer: t, action: 'receive' })}>{tr('inventory.transfers.receive')}</Button>}
                        {canTransfer && t.can_cancel && <Button size="sm" variant="ghost" onClick={() => setConfirm({ transfer: t, action: 'cancel' })}>{tr('common.cancel')}</Button>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={filters.setPage} /></PagePart>
          </>
        )}
      </PagePart>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm?.action === 'receive' ? tr('inventory.transfers.receiveTitle', { number: confirm.transfer.number }) : tr('inventory.transfers.cancelTitle', { number: confirm?.transfer.number ?? '' })}
        description={confirm?.action === 'receive' ? tr('inventory.transfers.receiveDescription', { store: confirm.transfer.to_store?.name ?? '' }) : cancelDescription(tr, confirm?.transfer)}
        confirmLabel={confirm?.action === 'receive' ? tr('inventory.transfers.receiveGoods') : tr('inventory.transfers.cancelTransfer')}
        destructive={confirm?.action === 'cancel'}
        pending={complete.isPending}
        onConfirm={() =>
          confirm &&
          complete.mutate({ id: confirm.transfer.id, action: confirm.action }, {
            onSuccess: (t) => toast.success(t.status === 'received' ? tr('inventory.transfers.received', { number: t.number }) : tr('inventory.transfers.cancelled', { number: t.number })),
            onError: (e) => toast.error(errorMessage(e)),
            onSettled: () => setConfirm(null),
          })
        }
      />
    </div>
  )
}

const DISPATCH_LINES = { batch: 'out', serials: 'out' } as const
const REQUEST_LINES = {} as const
const schemaFor = (options: typeof DISPATCH_LINES | typeof REQUEST_LINES) =>
  z
    .object({
      from_store_id: z.string().min(1, 'inventory.transfers.v.from'),
      to_store_id: z.string().min(1, 'inventory.transfers.v.to'),
      note: z.string().max(1000),
      lines: linesSchema(options),
    })
    .refine((v) => v.from_store_id !== v.to_store_id, { path: ['to_store_id'], message: 'inventory.transfers.v.different' })
type Values = z.infer<ReturnType<typeof schemaFor>>

/** Dispatch now (`/new`) or, with `request`, ask another store for stock (ST2b): no batches, nothing moves yet. */
function TransferForm({ request = false }: { request?: boolean }) {
  const t = useT()
  const navigate = useNavigate()
  const dispatch = useDispatchTransferMutation()
  const ask = useRequestTransferMutation()
  const form = useForm<Values>({ resolver: zodResolver(schemaFor(request ? REQUEST_LINES : DISPATCH_LINES)), defaultValues: { from_store_id: '', to_store_id: '', note: '', lines: [emptyLine()] } })
  const { errors, isDirty } = form.formState
  const fromStore = useWatch({ control: form.control, name: 'from_store_id' })
  // UX-IN-02: asks before typed lines are lost; the page's own move after sending passes.
  const leavingRef = useRef(false)
  const pending = dispatch.isPending || ask.isPending
  const sources = useTransferSourceStoresQuery(request)

  // An event handler, not a render-time call: the callbacks set leavingRef.
  const onSubmit = (event?: BaseSyntheticEvent) => form.handleSubmit((values) => {
    const input = { from_store_id: values.from_store_id, to_store_id: values.to_store_id, note: values.note.trim() || null }
    const onError = (error: Error) => handleLinesError(error, form.setError, ['from_store_id', 'to_store_id', 'note', 'lines'], values.lines)
    if (request) {
      ask.mutate({ ...input, lines: values.lines.map((l) => ({ variant_id: l.variant?.id ?? '', quantity: l.quantity.trim() })) }, {
        onSuccess: (r) => {
          leavingRef.current = true
          toast.success(t('inventory.transfers.requestSent', { number: r.number }))
          navigate(`/inventory/transfers/${r.id}`)
        },
        onError,
      })
      return
    }
    dispatch.mutate({ ...input, lines: values.lines.map((l) => toApiLine(l, DISPATCH_LINES)) }, {
      onSuccess: (r) => {
        leavingRef.current = true
        toast.success(t('inventory.transfers.dispatchedToast', { number: r.number }))
        navigate('/inventory/transfers')
      },
      onError,
    })
  })(event)

  return (
    <PageForm errors={errors} onSubmit={onSubmit} noValidate className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PagePart id="header">
        <div className="flex items-center gap-2">
          <PageItem id="back"><Button asChild variant="ghost" size="icon" aria-label={t('inventory.transfers.back')}><Link to="/inventory/transfers"><ArrowLeftIcon /></Link></Button></PageItem>
          <h1 className="font-heading text-2xl font-semibold tracking-tight"><PageTitle>{request ? t('inventory.transfers.requestStock') : t('inventory.transfers.newTitle')}</PageTitle></h1>
        </div>
      </PagePart>
      <UnsavedGuard when={isDirty} leavingRef={leavingRef} />
      <PagePart id="required_note">
        <PageItem id="text">{(words) => <p className="-mb-3 text-sm text-muted-foreground">{words(t('common.requiredNote'))}</p>}</PageItem>
      </PagePart>
      <PagePart id="route">
        <Card>
          <CardHead title={t('inventory.transfers.route')} />
          <PageFields as={CardContent} className="grid gap-4 sm:grid-cols-2">
            <FormField name="from_store_id" label={t('inventory.transfers.fromStore')} error={errors.from_store_id?.message} hint={request ? t('inventory.transfers.fromHint') : undefined} required>
              {(label) => (
                <Controller
                  control={form.control}
                  name="from_store_id"
                  render={({ field }) =>
                    request ? (
                      // Any active store of the organization, e.g. a central warehouse of a branch the user cannot access.
                      <Select value={field.value || undefined} onValueChange={field.onChange}>
                        <SelectTrigger className="w-full" aria-label={label} aria-invalid={!!errors.from_store_id || undefined}>
                          <SelectValue placeholder={sources.isPending ? t('common.store.loading') : t('common.store.placeholder')} />
                        </SelectTrigger>
                        <SelectContent>
                          {(sources.data ?? []).map((s) => <SelectItem key={s.id} value={s.id}>{s.name} · {s.branch.name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    ) : (
                      <StoreSelect value={field.value || null} onChange={field.onChange} aria-label={label} invalid={!!errors.from_store_id} />
                    )
                  }
                />
              )}
            </FormField>
            <FormField name="to_store_id" label={t('inventory.transfers.toStore')} error={errors.to_store_id?.message} hint={request ? t('inventory.transfers.toHintRequest') : t('inventory.transfers.toHint')} required>
              {(label) => <Controller control={form.control} name="to_store_id" render={({ field }) => <StoreSelect value={field.value || null} onChange={field.onChange} exclude={fromStore || null} aria-label={label} invalid={!!errors.to_store_id} />} />}
            </FormField>
            <FormField name="note" label={t('inventory.note')} error={errors.note?.message} className="sm:col-span-2"><Textarea rows={2} {...form.register('note')} /></FormField>
          </PageFields>
        </Card>
      </PagePart>
      <PagePart id="goods">
        <Card>
          <CardHead title={t('inventory.transfers.goods')} />
          <CardContent>
            <LinesEditor control={form.control} register={form.register} setValue={form.setValue} errors={errors} config={request ? {} : { ...DISPATCH_LINES, storeId: fromStore || null, stockedOnly: true }} />
          </CardContent>
        </Card>
      </PagePart>
      <PagePart id="actions">
        <PageItems className="flex justify-end gap-2">
          <PageItem id="cancel">{(words) => <Button type="button" variant="outline" onClick={() => navigate('/inventory/transfers')}>{words(t('common.cancel'))}</Button>}</PageItem>
          <PageItem id="submit">
            {(words) => (
              <Button type="submit" disabled={pending}>
                {pending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {words(request ? t('inventory.transfers.sendRequest') : t('inventory.transfers.dispatch'))}
              </Button>
            )}
          </PageItem>
        </PageItems>
      </PagePart>
    </PageForm>
  )
}

export const NewTransferPage = () => <TransferForm />
export const RequestTransferPage = () => <TransferForm request />

/** Name of a user reference; older servers send only an id. */
const personName = (ref: UserRef | undefined): string | null => (ref && typeof ref === 'object' ? ref.name : null)
const byWhom = (at: string | null | undefined, ref: UserRef | undefined, timeZone: string | undefined) =>
  `${formatDateTime(at, timeZone)}${personName(ref) ? ` · ${personName(ref)}` : ''}`

/** ST2b: one transfer — request, dispatch, receipt with discrepancies, challan. */
export function TransferPage() {
  const { t: tr, money } = useI18n()
  const { transferId } = useParams()
  const me = useAuth()
  const can = useCan()
  const { data: t, error, isPending, refetch } = useTransferQuery(transferId)
  const complete = useCompleteTransferMutation()
  const [open, setOpen] = useState<'receive' | 'dispatch' | 'reject' | 'cancel' | null>(null)
  const [rejectError, setRejectError] = useState<string | null>(null)

  if (isPending) return <LoadingState rows={6} label={tr('inventory.transfers.loadingOne')} />
  if (!t) return <ErrorState error={error} onRetry={() => refetch()} />

  const tz = me.organization?.timezone
  const canTransfer = can('inventory.transfer')
  const atSource = me.user.is_platform_admin || me.branches.some((b) => b.id === t.from_store?.branch_id)
  const canDispatch = canTransfer && (t.can_dispatch ?? (t.status === 'requested' && atSource))
  const canReject = canTransfer && (t.can_reject ?? (t.status === 'requested' && atSource))
  const lines = t.lines ?? []
  const received = t.status === 'received'
  const requested = lines.some((l) => l.requested_quantity != null)
  const notes = lines.some((l) => l.receive_note)

  const reject = (reason: string) => {
    setRejectError(null)
    complete.mutate({ id: t.id, action: 'reject', body: { reason } }, {
      onSuccess: (r) => {
        setOpen(null)
        toast.success(tr('inventory.transfers.rejectedToast', { number: r.number }))
      },
      onError: (e) => setRejectError(errorMessage(e)),
    })
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="ghost" size="icon" aria-label={tr('inventory.transfers.back')}><Link to="/inventory/transfers"><ArrowLeftIcon /></Link></Button>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">{t.number}</h1>
          <Badge variant={STATUS[t.status].variant}>{statusLabel(tr, t.status)}</Badge>
          {t.has_discrepancy && <Badge variant="warning">{tr('inventory.transfers.discrepancy')}</Badge>}
        </div>
        <div className="flex flex-wrap gap-2">
          {t.dispatched_at && <PdfButton path={transferChallanPath(t.id)} filename={`${t.number}-challan.pdf`} label={tr('inventory.transfers.printChallan')} />}
          {/* SC7: pick from the source store's shelves; put away at the destination once received. */}
          {atSource && (t.status === 'requested' || t.status === 'in_transit') && <PdfButton path={transferPickListPath(t.id)} filename={`${t.number}-pick-list.pdf`} label={tr('inventory.transfers.pickList')} />}
          {received && <PdfButton path={transferPutAwayPath(t.id)} filename={`${t.number}-put-away.pdf`} label={tr('inventory.transfers.putAway')} />}
          {canTransfer && t.can_cancel && <Button variant="outline" onClick={() => setOpen('cancel')}><XCircleIcon data-icon="inline-start" /> {tr('common.cancel')}</Button>}
          {canReject && <Button variant="outline" onClick={() => { setRejectError(null); setOpen('reject') }}><BanIcon data-icon="inline-start" /> {tr('inventory.reject')}</Button>}
          {canDispatch && <Button onClick={() => setOpen('dispatch')}><TruckIcon data-icon="inline-start" /> {tr('inventory.transfers.dispatch')}</Button>}
          {canTransfer && t.can_receive && <Button onClick={() => setOpen('receive')}><PackageCheckIcon data-icon="inline-start" /> {tr('inventory.transfers.receive')}</Button>}
        </div>
      </div>

      {t.status === 'rejected' && (
        <div role="note" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <span className="font-medium">{tr('inventory.transfers.requestRejected')}{personName(t.rejected_by) && ` ${tr('inventory.byName', { name: personName(t.rejected_by) ?? '' })}`}{t.rejected_at && ` ${tr('inventory.transfers.on', { date: formatDateTime(t.rejected_at, tz) })}`}:</span> {t.rejection_reason ?? '—'}
        </div>
      )}
      {t.status === 'requested' && (
        <div role="note" className="rounded-md border p-3 text-sm">
          {tr('inventory.transfers.requestedNote', { to: t.to_store?.name ?? tr('inventory.transfers.theDestination'), from: t.from_store?.name ?? tr('inventory.transfers.theSource') })}
        </div>
      )}

      <Card>
        <CardContent className="grid gap-3 pt-6 text-sm sm:grid-cols-3">
          <div><span className="text-muted-foreground">{tr('inventory.transfers.from')}</span><div className="font-medium">{t.from_store?.name} · {t.from_store?.branch_name}</div></div>
          <div><span className="text-muted-foreground">{tr('inventory.transfers.toLabel')}</span><div className="font-medium">{t.to_store?.name} · {t.to_store?.branch_name}</div></div>
          {t.requested_at && <div><span className="text-muted-foreground">{tr('inventory.transfers.requested')}</span><div className="font-medium">{byWhom(t.requested_at, t.requested_by, tz)}</div></div>}
          <div><span className="text-muted-foreground">{tr('inventory.transfers.dispatched')}</span><div className="font-medium">{t.dispatched_at ? byWhom(t.dispatched_at, t.dispatched_by, tz) : '—'}</div></div>
          {t.completed_at && <div><span className="text-muted-foreground">{received ? tr('inventory.transfers.receivedLabel') : tr('inventory.transfers.closed')}</span><div className="font-medium">{byWhom(t.completed_at, t.completed_by, tz)}</div></div>}
          {received && t.loss_total != null && (
            <div>
              <span className="text-muted-foreground">{tr('inventory.transfers.loss')}</span>
              <div className={`font-medium ${isZeroDecimal(t.loss_total) ? '' : 'text-destructive'}`} data-testid="loss-total">{money(t.loss_total, me.organization?.base_currency)}</div>
            </div>
          )}
          {t.note && <div className="sm:col-span-3"><span className="text-muted-foreground">{tr('inventory.note')}</span><div className="break-words">{t.note}</div></div>}
        </CardContent>
      </Card>

      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{tr('inventory.col.product')}</TableHead>
              <TableHead>{tr('inventory.col.batch')}</TableHead>
              {requested && <TableHead className="text-right">{tr('inventory.transfers.requested')}</TableHead>}
              <TableHead className="text-right">{t.dispatched_at ? tr('inventory.transfers.sent') : tr('inventory.transfers.toSend')}</TableHead>
              {received && <TableHead className="text-right">{tr('inventory.transfers.receivedLabel')}</TableHead>}
              {received && <TableHead className="text-right">{tr('inventory.transfers.damaged')}</TableHead>}
              {received && <TableHead className="text-right">{tr('inventory.transfers.short')}</TableHead>}
              {notes && <TableHead>{tr('inventory.transfers.receiveNote')}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((l) => (
              <TableRow key={l.id}>
                <TableCell className="text-sm">{variantLabel(l.variant)}<div className="text-xs text-muted-foreground">{l.variant?.sku}</div></TableCell>
                <TableCell className="text-sm">{l.batch ? <><BatchLink id={l.batch.id}>{l.batch.batch_number}</BatchLink>{l.batch.expires_on ? ` · ${tr('inventory.transfers.exp', { date: l.batch.expires_on })}` : ''}</> : '—'}</TableCell>
                {requested && <TableCell className="text-right">{trimDecimal(l.requested_quantity ?? '0')}</TableCell>}
                <TableCell className="text-right">{trimDecimal(l.quantity)}</TableCell>
                {received && <TableCell className="text-right">{trimDecimal(l.received_quantity ?? l.quantity)}</TableCell>}
                {received && <TableCell className="text-right">{trimDecimal(l.damaged_quantity ?? '0')}</TableCell>}
                {received && <TableCell className={`text-right ${isZeroDecimal(l.short_quantity) ? '' : 'font-medium text-destructive'}`}>{trimDecimal(l.short_quantity ?? '0')}</TableCell>}
                {notes && <TableCell className="text-sm break-words">{l.receive_note ?? ''}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {open === 'receive' && <ReceiveTransferDialog transfer={t} onClose={() => setOpen(null)} />}
      {open === 'dispatch' && <DispatchRequestDialog transfer={t} onClose={() => setOpen(null)} />}
      <ReasonDialog
        key={open === 'reject' ? 'reject-open' : 'reject-closed'}
        open={open === 'reject'}
        onOpenChange={(o) => setOpen(o ? 'reject' : null)}
        title={tr('inventory.adjustments.rejectTitle', { number: t.number })}
        description={tr('inventory.transfers.rejectDescription', { store: t.to_store?.name ?? tr('inventory.transfers.theRequester') })}
        confirmLabel={tr('inventory.transfers.rejectRequest')}
        max={200}
        hint={tr('inventory.transfers.rejectHint')}
        pending={complete.isPending}
        error={rejectError}
        onConfirm={reject}
      />
      <ConfirmDialog
        open={open === 'cancel'}
        onOpenChange={(o) => !o && setOpen(null)}
        title={tr('inventory.transfers.cancelTitle', { number: t.number })}
        description={cancelDescription(tr, t)}
        confirmLabel={t.status === 'requested' ? tr('inventory.transfers.cancelRequest') : tr('inventory.transfers.cancelTransfer')}
        pending={complete.isPending}
        onConfirm={() =>
          complete.mutate({ id: t.id, action: 'cancel' }, {
            onSuccess: (r) => toast.success(tr('inventory.transfers.cancelled', { number: r.number })),
            onError: (e) => toast.error(errorMessage(e)),
            onSettled: () => setOpen(null),
          })
        }
      />
    </div>
  )
}

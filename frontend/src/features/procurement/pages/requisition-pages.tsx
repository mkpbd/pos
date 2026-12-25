import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { ArrowLeftIcon, BanIcon, CheckIcon, GitBranchPlusIcon, PlusIcon, SendIcon, XCircleIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { PURCHASING_TABS } from '@/features/inventory/sections'
import { PO_STATUS, poStatusLabel } from '@/features/purchasing/api'
import { useIdempotencyKey } from '@/features/returns/api'
import { variantDisplayName } from '@/features/supply-chain/api'
import {
  PROCUREMENT_PERMISSIONS,
  requisitionListQuery,
  useRequisitionActionMutation,
  useRequisitionQuery,
  useRequisitionsQuery,
  type Requisition,
  type RequisitionStatus,
} from '@/features/procurement/api'
import {
  APPROVAL_LEVEL,
  hasRemaining,
  mayApprove,
  mayCancelRequisition,
  mayEditRequisition,
  REQUISITION_STATUS,
  REQUISITION_TABS,
  requisitionTabLabel,
  RFQ_STATUS,
  requisitionTimeline,
  statusBadge,
} from '@/features/procurement/procurement'
import { ApprovalLevelBadge, Field, ReasonDialog, Timeline } from '@/features/procurement/components/shared'
import { ConvertDialog } from '@/features/procurement/components/convert-dialog'
import { RequisitionForm } from '@/features/procurement/components/requisition-form'
import { formatDateTime } from '@/features/web-orders/orders'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, useT } from '@/i18n/use-i18n'
import { isZeroDecimal, trimDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'

type Tab = RequisitionStatus | 'all'

/** /purchasing/requisitions — requests to buy, by status (requesters see their own). */
export function RequisitionsPage() {
  const can = useCan()
  // AC0: estimates are costs — the API sends them only with products.view_cost.
  const showCost = can('products.view_cost')
  const me = useAuth()
  const { t, money } = useI18n()
  const [params, setParams] = useSearchParams()
  const tab = (REQUISITION_TABS as string[]).includes(params.get('status') ?? '') ? (params.get('status') as Tab) : 'all'
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim())
  const query = requisitionListQuery({ status: tab, search: term })
  const { data, error, isPending, refetch } = useRequisitionsQuery({ ...query, page })
  const seesAll = can(PROCUREMENT_PERMISSIONS.view) || can(PROCUREMENT_PERMISSIONS.approve) || can(PROCUREMENT_PERMISSIONS.approveHigh)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('procurement.page.title')}
        description={seesAll ? t('procurement.requisitions.descriptionAll') : t('procurement.requisitions.descriptionOwn')}
        actions={
          <>
            <PageItem id="export"><ExportMenu list="purchaseRequisitions" title={t('procurement.requisitions.export')} query={query} disabled={!data?.items.length} /></PageItem>
            {can(PROCUREMENT_PERMISSIONS.request) && (
              <PageItem id="create">
                {(words) => <Button asChild><Link to="/purchasing/requisitions/new"><PlusIcon data-icon="inline-start" /> {words(t('procurement.requisitions.new'))}</Link></Button>}
              </PageItem>
            )}
          </>
        }
      />
      <SectionTabs tabs={PURCHASING_TABS} label={t('procurement.page.sections')} />
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-center justify-between gap-3">
          <PageItem id="status">
            <div className="overflow-x-auto">
              <Tabs value={tab} onValueChange={(v) => { setParams(v === 'all' ? {} : { status: v }, { replace: true }); setPage(1) }}>
                <TabsList aria-label={t('procurement.requisitions.statusAria')}>
                  {REQUISITION_TABS.map((s) => <TabsTrigger key={s} value={s}>{requisitionTabLabel(s)}</TabsTrigger>)}
                </TabsList>
              </Tabs>
            </div>
          </PageItem>
          <PageItem id="search">
            {(words) => <Input aria-label={words(t('procurement.requisitions.searchAria'))} placeholder={words(t('procurement.requisitions.searchPlaceholder'))} className="w-full sm:max-w-xs" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />}
          </PageItem>
        </PageItems>
      </PagePart>
      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={5} label={t('procurement.requisitions.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={tab !== 'all' || term ? t('procurement.requisitions.emptyMatch') : t('procurement.requisitions.emptyNone')} description={tab === 'all' && !term && can(PROCUREMENT_PERMISSIONS.request) ? t('procurement.requisitions.emptyHint') : undefined} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={t('procurement.requisitions.tableAria')}>
                <TableHeader>
                  <TableRow>
                    <TableHead column="number">{t('procurement.col.number')}</TableHead>
                    <TableHead column="store" className="hidden md:table-cell">{t('procurement.requisitions.col.store')}</TableHead>
                    <TableHead column="requested_by" className="hidden sm:table-cell">{t('procurement.field.requestedBy')}</TableHead>
                    <TableHead column="needed_by" className="hidden lg:table-cell">{t('procurement.field.neededBy')}</TableHead>
                    <TableHead column="status">{t('procurement.col.status')}</TableHead>
                    {showCost && <TableHead column="estimate" className="text-right">{t('procurement.col.estimate')}</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((r) => {
                    const status = statusBadge(REQUISITION_STATUS, r.status)
                    return (
                      <TableRow key={r.id}>
                        <TableCell column="number">
                          <Link to={`/purchasing/requisitions/${r.id}`} className="font-mono text-sm underline-offset-4 hover:underline">{r.number}</Link>
                          <div className="text-xs text-muted-foreground sm:hidden">{r.requested_by?.name}</div>
                        </TableCell>
                        <TableCell column="store" className="hidden text-sm md:table-cell">{r.store?.name}{r.store?.branch_name && <span className="text-muted-foreground"> · {r.store.branch_name}</span>}</TableCell>
                        <TableCell column="requested_by" className="hidden text-sm sm:table-cell">{r.requested_by?.name ?? '—'}{r.requested_by?.id === me.user.id && <span className="text-muted-foreground">{t('procurement.requisitions.you')}</span>}</TableCell>
                        <TableCell column="needed_by" className="hidden text-sm lg:table-cell">{r.needed_by ?? '—'}</TableCell>
                        <TableCell column="status">
                          <div className="flex flex-wrap gap-1">
                            <Badge variant={status.variant}>{status.label}</Badge>
                            {r.status === 'submitted' && <ApprovalLevelBadge level={r.approval_level} />}
                          </div>
                        </TableCell>
                        {showCost && <TableCell column="estimate" className="text-right font-mono">{money(r.estimated_total, r.currency ?? me.organization?.base_currency)}</TableCell>}
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>
    </div>
  )
}

type Pending = 'submit' | 'approve' | 'reject' | 'cancel' | 'convert' | null

function RequisitionView({ requisition: req }: { requisition: Requisition }) {
  const me = useAuth()
  const can = useCan()
  const { t, money } = useI18n()
  const timeZone = me.organization?.timezone
  const currency = req.currency ?? me.organization?.base_currency
  // AC0: the API leaves the estimates out without products.view_cost.
  const showCost = req.estimated_total !== null
  const action = useRequisitionActionMutation()
  const keys = { submit: useIdempotencyKey(), approve: useIdempotencyKey(), reject: useIdempotencyKey(), cancel: useIdempotencyKey() }
  const [dialog, setDialog] = useState<Pending>(null)
  const [rejectError, setRejectError] = useState<string | null>(null)
  const status = statusBadge(REQUISITION_STATUS, req.status)
  const own = req.requested_by?.id === me.user.id

  const approver = req.status === 'submitted' && mayApprove({ approval_level: req.approval_level, owner: req.requested_by, can_approve: req.can_approve }, me, can)
  const canSubmit = req.status === 'draft' && (req.can_submit ?? (own || can(PROCUREMENT_PERMISSIONS.manage)))
  const canCancel = mayCancelRequisition(req, me, can)
  const canConvert = req.status === 'approved' && (req.can_convert ?? can(PROCUREMENT_PERMISSIONS.manage)) && (req.lines ?? []).some(hasRemaining)

  const run = (kind: 'submit' | 'approve' | 'reject' | 'cancel', reason?: string) => {
    const payload = { id: req.id, action: kind, reason }
    const key = keys[kind]
    setRejectError(null)
    action.mutate({ ...payload, idempotencyKey: key.keyFor(payload) }, {
      onSuccess: (r) => {
        key.settle()
        setDialog(null)
        toast.success(
          kind === 'submit'
            ? r.status === 'approved' ? t('procurement.requisitions.approvedAuto', { number: r.number }) : t('procurement.toast.submitted', { number: r.number })
            : t(kind === 'approve' ? 'procurement.toast.approved' : kind === 'reject' ? 'procurement.toast.rejected' : 'procurement.toast.cancelled', { number: r.number }),
        )
      },
      onError: (e) => {
        key.settle(e)
        if (kind === 'reject') setRejectError(errorMessage(e))
        else {
          toast.error(errorMessage(e))
          setDialog(null)
        }
      },
    })
  }

  const lines = req.lines ?? []

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="ghost" size="icon" aria-label={t('procurement.requisitions.back')}><Link to="/purchasing/requisitions"><ArrowLeftIcon /></Link></Button>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">{req.number}</h1>
          <Badge variant={status.variant}>{status.label}</Badge>
          <ApprovalLevelBadge level={req.approval_level} />
        </div>
        <div className="flex flex-wrap gap-2">
          {canCancel && <Button variant="outline" onClick={() => setDialog('cancel')}><XCircleIcon data-icon="inline-start" /> {t('procurement.requisitions.cancel')}</Button>}
          {canSubmit && <Button onClick={() => setDialog('submit')}><SendIcon data-icon="inline-start" /> {t('procurement.requisitions.submitForApproval')}</Button>}
          {approver && (
            <>
              <Button variant="outline" onClick={() => { setRejectError(null); setDialog('reject') }}><BanIcon data-icon="inline-start" /> {t('procurement.approvals.reject')}</Button>
              <Button onClick={() => setDialog('approve')}><CheckIcon data-icon="inline-start" /> {t('procurement.approvals.approve')}</Button>
            </>
          )}
          {canConvert && <Button onClick={() => setDialog('convert')}><GitBranchPlusIcon data-icon="inline-start" /> {t('procurement.convert.submit')}</Button>}
        </div>
      </div>

      {req.status === 'submitted' && req.approval_level && (
        <div role="note" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
          <div className="font-medium">{t('procurement.requisitions.waitingFor', { level: APPROVAL_LEVEL[req.approval_level].label.toLowerCase() })}</div>
          <p className="text-muted-foreground">{APPROVAL_LEVEL[req.approval_level].who}</p>
          {own && !approver && <p className="text-muted-foreground">{t('procurement.requisitions.ownNote')}</p>}
        </div>
      )}
      {req.status === 'rejected' && req.rejection_reason && (
        <div role="note" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <span className="font-medium">{req.rejected_by ? t('procurement.requisitions.rejectedBy', { name: req.rejected_by.name }) : t('procurement.requisitions.rejected')}</span> {req.rejection_reason}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Card>
            <CardContent className="pt-6">
              <dl className="grid gap-3 text-sm sm:grid-cols-3">
                <Field label={t('procurement.field.forStore')}>{req.store?.name ?? '—'}{req.store?.branch_name && <span className="font-normal text-muted-foreground"> · {req.store.branch_name}</span>}</Field>
                <Field label={t('procurement.field.requestedBy')}>{req.requested_by?.name ?? '—'}</Field>
                <Field label={t('procurement.field.neededBy')}>{req.needed_by ?? '—'}</Field>
                {showCost && <Field label={t('procurement.requisitions.totalInclTax')}>{money(req.estimated_total, currency)}</Field>}
                {req.approved_by && <Field label={t('procurement.requisitions.approvedBy')}>{req.approved_by.name}</Field>}
                {req.notes && <Field label={t('procurement.field.notes')} className="sm:col-span-3">{req.notes}</Field>}
              </dl>
            </CardContent>
          </Card>
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('procurement.requestedItems')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('procurement.col.product')}</TableHead>
                  <TableHead className="text-right">{t('procurement.col.qty')}</TableHead>
                  {showCost && <TableHead className="hidden text-right sm:table-cell">{t('procurement.requisitions.col.estCost')}</TableHead>}
                  <TableHead className="hidden md:table-cell">{t('procurement.col.supplier')}</TableHead>
                  <TableHead className="text-right">{t('procurement.requisitions.col.converted')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>
                      <div className="font-medium">{variantDisplayName(l.variant)}</div>
                      <div className="font-mono text-xs text-muted-foreground">{l.variant?.sku}</div>
                      {l.notes && <div className="text-xs text-muted-foreground">{l.notes}</div>}
                    </TableCell>
                    <TableCell className="text-right font-mono">{trimDecimal(l.quantity)} {l.variant?.unit_code ?? l.variant?.unit}</TableCell>
                    {showCost && <TableCell className="hidden text-right font-mono sm:table-cell">{l.estimated_unit_cost ? money(l.estimated_unit_cost, undefined, 2) : '—'}</TableCell>}
                    <TableCell className="hidden text-sm md:table-cell">{l.suggested_supplier?.name ?? '—'}</TableCell>
                    <TableCell className="text-right font-mono">{isZeroDecimal(l.converted_quantity) ? '—' : trimDecimal(l.converted_quantity)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              {showCost && (
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={4} className="text-right font-semibold">{t('procurement.estimatedTotal')}</TableCell>
                    <TableCell className="text-right font-mono font-semibold">{money(req.estimated_total, currency)}</TableCell>
                  </TableRow>
                </TableFooter>
              )}
            </Table>
          </div>
        </div>
        <div className="flex flex-col gap-6">
          {((req.purchase_orders ?? []).length > 0 || (req.rfqs ?? []).length > 0) && (
            <Card>
              <CardHeader><CardTitle>{t('procurement.requisitions.convertedTo')}</CardTitle></CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-2 text-sm" aria-label={t('procurement.requisitions.convertedAria')}>
                  {(req.purchase_orders ?? []).map((po) => (
                    <li key={po.id} className="flex flex-wrap items-center gap-2">
                      {can(PROCUREMENT_PERMISSIONS.view) ? <Link to={`/purchasing/orders/${po.id}`} className="font-mono underline-offset-4 hover:underline">{po.number}</Link> : <span className="font-mono">{po.number}</span>}
                      {po.supplier && <span className="text-muted-foreground">{po.supplier.name}</span>}
                      {po.status && <Badge variant={statusBadge(PO_STATUS, po.status).variant}>{poStatusLabel(po.status)}</Badge>}
                    </li>
                  ))}
                  {(req.rfqs ?? []).map((rfq) => (
                    <li key={rfq.id} className="flex flex-wrap items-center gap-2">
                      {can(PROCUREMENT_PERMISSIONS.view) ? <Link to={`/purchasing/rfqs/${rfq.id}`} className="font-mono underline-offset-4 hover:underline">{rfq.number}</Link> : <span className="font-mono">{rfq.number}</span>}
                      {rfq.status && <Badge variant={statusBadge(RFQ_STATUS, rfq.status).variant}>{statusBadge(RFQ_STATUS, rfq.status).label}</Badge>}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader><CardTitle>{t('procurement.requisitions.history')}</CardTitle></CardHeader>
            <CardContent><Timeline entries={requisitionTimeline(req)} timeZone={timeZone} label={t('procurement.requisitions.historyAria')} /></CardContent>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={dialog === 'submit' || dialog === 'approve' || dialog === 'cancel'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={dialog === 'approve' ? t('procurement.requisitions.approveTitle', { number: req.number }) : dialog === 'cancel' ? t('procurement.confirm.cancelTitle', { number: req.number }) : t('procurement.requisitions.submitTitle', { number: req.number })}
        description={
          dialog === 'approve'
            ? showCost
              ? t('procurement.requisitions.approveDescription', { amount: money(req.estimated_total, currency) })
              : t('procurement.requisitions.approveDescriptionNoAmount')
            : dialog === 'cancel'
              ? t('procurement.requisitions.cancelDescription')
              : t('procurement.requisitions.submitDescription')
        }
        confirmLabel={dialog === 'approve' ? t('procurement.approvals.approve') : dialog === 'cancel' ? t('procurement.requisitions.cancel') : t('procurement.requisitions.submit')}
        destructive={dialog === 'cancel'}
        pending={action.isPending}
        onConfirm={() => dialog && dialog !== 'reject' && dialog !== 'convert' && run(dialog)}
      />
      <ReasonDialog
        key={dialog === 'reject' ? 'reject-open' : 'reject-closed'}
        open={dialog === 'reject'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('procurement.approvals.rejectTitle', { number: req.number })}
        description={t('procurement.approvals.rejectRequester')}
        confirmLabel={t('procurement.requisitions.rejectConfirm')}
        pending={action.isPending}
        error={rejectError}
        onConfirm={(reason) => run('reject', reason)}
      />
      {/* Not gated on canConvert: after a full conversion the refreshed requisition can no longer be
          converted, but the dialog must stay open to show the documents it created. */}
      {dialog === 'convert' && <ConvertDialog requisition={req} open onOpenChange={(open) => !open && setDialog(null)} />}
      <p className="text-xs text-muted-foreground">{t('procurement.requisitions.created', { time: formatDateTime(req.created_at, timeZone) })}</p>
    </div>
  )
}

/** /purchasing/requisitions/new and /purchasing/requisitions/:requisitionId */
export function RequisitionPage() {
  const { requisitionId } = useParams()
  const me = useAuth()
  const can = useCan()
  const t = useT()
  const { data, error, isPending, refetch } = useRequisitionQuery(requisitionId)

  if (!requisitionId) return <RequisitionForm key="new" />
  if (isPending) return <LoadingState rows={6} label={t('procurement.requisitions.loadingOne')} />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />

  return mayEditRequisition(data, me, can) ? <RequisitionForm key={data.id} requisition={data} /> : <RequisitionView requisition={data} />
}

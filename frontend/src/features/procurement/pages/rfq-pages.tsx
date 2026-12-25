import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { ArrowLeftIcon, AwardIcon, BanIcon, FileDownIcon, Loader2Icon, LockIcon, NotebookPenIcon, PlusIcon, UserMinusIcon, UserPlusIcon, XCircleIcon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PageFields, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { exportErrorMessage } from '@/features/exports/errors'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { PURCHASING_TABS } from '@/features/inventory/sections'
import { PO_STATUS, poStatusLabel } from '@/features/purchasing/api'
import { useIdempotencyKey } from '@/features/returns/api'
import { variantDisplayName } from '@/features/supply-chain/api'
import {
  canRemoveInvite,
  PROCUREMENT_PERMISSIONS,
  rfqListQuery,
  rfqPdfPath,
  useInviteSuppliersMutation,
  useRecordQuoteMutation,
  useRemoveRfqSupplierMutation,
  useRfqActionMutation,
  useRfqComparisonQuery,
  useRfqQuery,
  useRfqsQuery,
  type Rfq,
  type RfqStatus,
  type RfqSupplier,
  type SupplierSummary,
} from '@/features/procurement/api'
import { historyTimeline, RFQ_STATUS, RFQ_TABS, rfqTabLabel, statusBadge } from '@/features/procurement/procurement'
import { AwardDialog, ComparisonMatrix } from '@/features/procurement/components/comparison'
import { QuoteDialog } from '@/features/procurement/components/quote-dialog'
import { RfqForm } from '@/features/procurement/components/rfq-form'
import { Field, Timeline } from '@/features/procurement/components/shared'
import { EmailBadge, SupplierChecklist } from '@/features/procurement/components/supplier-pickers'
import { formatDateTime } from '@/features/web-orders/orders'
import { downloadFile } from '@/lib/api/download'
import { errorMessage } from '@/i18n/api-errors'
import { translate, useI18n, useT } from '@/i18n/use-i18n'
import { trimDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'

type Tab = RfqStatus | 'all'

/** /purchasing/rfqs — requests for quotation to several suppliers. */
export function RfqsPage() {
  const can = useCan()
  const t = useT()
  const [params, setParams] = useSearchParams()
  const tab = (RFQ_TABS as string[]).includes(params.get('status') ?? '') ? (params.get('status') as Tab) : 'all'
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim())
  const query = rfqListQuery({ status: tab, search: term })
  const { data, error, isPending, refetch } = useRfqsQuery({ ...query, page })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('procurement.page.title')}
        description={t('procurement.rfqs.description')}
        actions={
          <>
            <PageItem id="export"><ExportMenu list="rfqs" title={t('procurement.rfqs.export')} query={query} disabled={!data?.items.length} /></PageItem>
            {can(PROCUREMENT_PERMISSIONS.manage) && <PageItem id="create">{(words) => <Button asChild><Link to="/purchasing/rfqs/new"><PlusIcon data-icon="inline-start" /> {words(t('procurement.rfqs.new'))}</Link></Button>}</PageItem>}
          </>
        }
      />
      <SectionTabs tabs={PURCHASING_TABS} label={t('procurement.page.sections')} />
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-center justify-between gap-3">
          <PageItem id="status">
            <div className="overflow-x-auto">
              <Tabs value={tab} onValueChange={(v) => { setParams(v === 'all' ? {} : { status: v }, { replace: true }); setPage(1) }}>
                <TabsList aria-label={t('procurement.rfqs.statusAria')}>
                  {RFQ_TABS.map((s) => <TabsTrigger key={s} value={s}>{rfqTabLabel(s)}</TabsTrigger>)}
                </TabsList>
              </Tabs>
            </div>
          </PageItem>
          <PageItem id="search">
            {(words) => <Input aria-label={words(t('procurement.rfqs.searchAria'))} placeholder={words(t('procurement.rfqs.searchPlaceholder'))} className="w-full sm:max-w-xs" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />}
          </PageItem>
        </PageItems>
      </PagePart>
      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={5} label={t('procurement.rfqs.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={tab !== 'all' || term ? t('procurement.rfqs.emptyMatch') : t('procurement.rfqs.emptyNone')} description={tab === 'all' && !term ? t('procurement.rfqs.emptyHint') : undefined} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={t('procurement.rfqs.tableAria')}>
                <TableHeader>
                  <TableRow>
                    <TableHead column="number">{t('procurement.col.number')}</TableHead>
                    <TableHead column="title">{t('procurement.field.title')}</TableHead>
                    <TableHead column="reply_by" className="hidden md:table-cell">{t('procurement.field.replyBy')}</TableHead>
                    <TableHead column="quotes" className="hidden sm:table-cell text-right">{t('procurement.rfqs.col.quotes')}</TableHead>
                    <TableHead column="status">{t('procurement.col.status')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((r) => {
                    const status = statusBadge(RFQ_STATUS, r.status)
                    return (
                      <TableRow key={r.id}>
                        <TableCell column="number"><Link to={`/purchasing/rfqs/${r.id}`} className="font-mono text-sm underline-offset-4 hover:underline">{r.number}</Link></TableCell>
                        <TableCell column="title" className="text-sm">
                          {r.title}
                          {r.requisition && <div className="font-mono text-xs text-muted-foreground">{r.requisition.number}</div>}
                        </TableCell>
                        <TableCell column="reply_by" className="hidden text-sm md:table-cell">{r.reply_by ?? '—'}</TableCell>
                        <TableCell column="quotes" className="hidden text-right text-sm sm:table-cell">{r.quote_count ?? '—'} / {r.supplier_count ?? '—'}</TableCell>
                        <TableCell column="status"><Badge variant={status.variant}>{status.label}</Badge></TableCell>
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

function PdfButton({ rfq, invite }: { rfq: Rfq; invite: RfqSupplier }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const download = async () => {
    setBusy(true)
    try {
      const file = await downloadFile(rfqPdfPath(rfq.id, invite.supplier.id), { fallbackFilename: `${rfq.number}-${invite.supplier.code ?? invite.supplier.name}.pdf` })
      toast.success(t('common.export.downloaded', { file: file.filename }))
    } catch (error) {
      toast.error(exportErrorMessage(error, 'pdf'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button variant="outline" size="sm" disabled={busy} aria-label={t('procurement.rfqs.pdfAria', { name: invite.supplier.name })} onClick={() => void download()}>
      {busy ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <FileDownIcon data-icon="inline-start" />} PDF
    </Button>
  )
}

/** More suppliers for an RFQ; on a sent RFQ they get the request at once. */
function InviteDialog({ rfq, onClose }: { rfq: Rfq; onClose: () => void }) {
  const t = useT()
  const [chosen, setChosen] = useState<SupplierSummary[]>([])
  const [error, setError] = useState<string | null>(null)
  const invite = useInviteSuppliersMutation()
  const idempotency = useIdempotencyKey()
  const submit = () => {
    const payload = { id: rfq.id, supplierIds: chosen.map((s) => s.id) }
    setError(null)
    invite.mutate({ ...payload, idempotencyKey: idempotency.keyFor(payload) }, {
      onSuccess: () => {
        idempotency.settle()
        toast.success(t('procurement.rfqs.invited', { count: chosen.length, number: rfq.number }))
        onClose()
      },
      onError: (e) => {
        idempotency.settle(e)
        setError(errorMessage(e))
      },
    })
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('procurement.rfqs.inviteTitle')}</DialogTitle>
          <DialogDescription>{t('procurement.rfqs.inviteDescription')}</DialogDescription>
        </DialogHeader>
        <SupplierChecklist selected={chosen} onChange={setChosen} exclude={(rfq.suppliers ?? []).map((s) => s.supplier.id)} hint={t('procurement.suppliers.selected')} />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button onClick={submit} disabled={invite.isPending || chosen.length === 0}>
            {invite.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('procurement.rfqs.invite')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function quoteBadge(invite: RfqSupplier): { label: string; variant: 'success' | 'destructive' | 'outline' } {
  if (invite.quote?.status === 'received') return { label: translate('procurement.rfqs.quoted'), variant: 'success' }
  if (invite.quote?.status === 'declined') return { label: translate('procurement.rfqs.declined'), variant: 'destructive' }
  return { label: translate('procurement.rfqs.awaitingQuote'), variant: 'outline' }
}

function SuppliersCard({ rfq, manage, canRemove, onRecord, onDecline, onRemove, onInvite }: {
  rfq: Rfq
  manage: boolean
  canRemove: (invite: RfqSupplier) => boolean
  onRecord: (invite: RfqSupplier) => void
  onDecline: (invite: RfqSupplier) => void
  onRemove: (invite: RfqSupplier) => void
  onInvite?: () => void
}) {
  const me = useAuth()
  const t = useT()
  const timeZone = me.organization?.timezone
  const sent = rfq.status !== 'draft' && rfq.status !== 'cancelled'
  const open = rfq.status === 'sent'
  const invites = rfq.suppliers ?? []
  const manual = invites.filter((s) => s.send_manually ?? !s.emailed_at)

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <PageItem id="heading">{(words) => <CardTitle>{words(t('procurement.rfqs.suppliers'))}</CardTitle>}</PageItem>
          {onInvite && <PageItem id="invite">{(words) => <Button variant="outline" size="sm" onClick={onInvite}><UserPlusIcon data-icon="inline-start" /> {words(t('procurement.rfqs.invite'))}</Button>}</PageItem>}
        </div>
        {sent && (
          <PageItem id="intro">
            <CardDescription>
              {manual.length === 0 ? t('procurement.rfqs.allEmailed') : t('procurement.rfqs.someManual', { emailed: String(invites.length - manual.length), manual: String(manual.length) })}
            </CardDescription>
          </PageItem>
        )}
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y" aria-label={t('procurement.rfqs.invitedAria')}>
          {invites.map((invite) => {
            const badge = quoteBadge(invite)
            return (
              <li key={invite.id} className="flex flex-wrap items-center justify-between gap-2 py-2" aria-label={invite.supplier.name}>
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{invite.supplier.name}</span>
                    <EmailBadge email={invite.supplier.email} />
                    <Badge variant={badge.variant}>{badge.label}</Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {sent && (invite.emailed_at ? t('procurement.rfqs.emailedAt', { time: formatDateTime(invite.emailed_at, timeZone) }) : t('procurement.rfqs.notEmailed'))}
                    {invite.quote?.status === 'received' && `${t('procurement.rfqs.receivedAt', { time: formatDateTime(invite.quote.received_at, timeZone) })}${invite.quote.valid_until ? t('procurement.rfqs.validUntil', { date: invite.quote.valid_until }) : ''}`}
                  </div>
                </div>
                <PageItems className="flex flex-wrap gap-1">
                  {sent && <PageItem id="pdf"><PdfButton rfq={rfq} invite={invite} /></PageItem>}
                  {canRemove(invite) && (
                    <PageItem id="remove">
                      <Button variant="ghost" size="sm" aria-label={t('procurement.rfqs.removeAria', { name: invite.supplier.name })} onClick={() => onRemove(invite)}>
                        <UserMinusIcon data-icon="inline-start" /> {t('common.remove')}
                      </Button>
                    </PageItem>
                  )}
                  {manage && open && (
                    <>
                      <PageItem id="record_quote">
                        <Button variant="outline" size="sm" aria-label={t('procurement.rfqs.recordAria', { name: invite.supplier.name })} onClick={() => onRecord(invite)}>
                          <NotebookPenIcon data-icon="inline-start" /> {invite.quote?.status === 'received' ? t('procurement.rfqs.editQuote') : t('procurement.rfqs.recordQuote')}
                        </Button>
                      </PageItem>
                      {invite.quote?.status !== 'declined' && (
                        <PageItem id="decline">
                          <Button variant="ghost" size="sm" aria-label={t('procurement.rfqs.declineAria', { name: invite.supplier.name })} onClick={() => onDecline(invite)}>
                            <BanIcon data-icon="inline-start" /> {t('procurement.rfqs.declined')}
                          </Button>
                        </PageItem>
                      )}
                    </>
                  )}
                </PageItems>
              </li>
            )
          })}
        </ul>
      </CardContent>
    </Card>
  )
}

function RfqView({ rfq }: { rfq: Rfq }) {
  const me = useAuth()
  const can = useCan()
  const { t, money } = useI18n()
  const timeZone = me.organization?.timezone
  const manage = can(PROCUREMENT_PERMISSIONS.manage)
  const status = statusBadge(RFQ_STATUS, rfq.status)
  const received = (rfq.suppliers ?? []).filter((s) => s.quote?.status === 'received').length
  const showComparison = rfq.status !== 'draft' && rfq.status !== 'cancelled' && received > 0
  const comparison = useRfqComparisonQuery(rfq, showComparison)
  const action = useRfqActionMutation()
  const record = useRecordQuoteMutation()
  const removeSupplier = useRemoveRfqSupplierMutation()
  const [removing, setRemoving] = useState<RfqSupplier | null>(null)
  const keys = { close: useIdempotencyKey(), cancel: useIdempotencyKey(), decline: useIdempotencyKey() }
  const [confirm, setConfirm] = useState<'close' | 'cancel' | null>(null)
  const [quoting, setQuoting] = useState<RfqSupplier | null>(null)
  const [declining, setDeclining] = useState<RfqSupplier | null>(null)
  const [awarding, setAwarding] = useState(false)
  const [inviting, setInviting] = useState(false)
  const canAward = (rfq.can_award ?? (manage && rfq.status === 'sent')) && received > 0
  const canClose = rfq.can_close ?? (manage && rfq.status === 'sent')
  const canCancel = rfq.can_cancel ?? (manage && (rfq.status === 'draft' || rfq.status === 'sent'))

  const run = (kind: 'close' | 'cancel') => {
    const payload = { id: rfq.id, action: kind }
    action.mutate({ ...payload, idempotencyKey: keys[kind].keyFor(payload) }, {
      onSuccess: (r) => { keys[kind].settle(); toast.success(t(kind === 'close' ? 'procurement.toast.closed' : 'procurement.toast.cancelled', { number: r.number })) },
      onError: (e) => { keys[kind].settle(e); toast.error(errorMessage(e)) },
      onSettled: () => setConfirm(null),
    })
  }

  const decline = (invite: RfqSupplier) => {
    const payload = { rfqId: rfq.id, input: { supplier_id: invite.supplier.id, status: 'declined' as const, valid_until: null, notes: null, lines: [] } }
    record.mutate({ ...payload, idempotencyKey: keys.decline.keyFor(payload) }, {
      onSuccess: () => { keys.decline.settle(); toast.success(t('procurement.rfqs.markedDeclined', { name: invite.supplier.name })) },
      onError: (e) => { keys.decline.settle(e); toast.error(errorMessage(e)) },
      onSettled: () => setDeclining(null),
    })
  }

  const remove = (invite: RfqSupplier) => {
    removeSupplier.mutate({ rfqId: rfq.id, supplierId: invite.supplier.id }, {
      onSuccess: () => toast.success(t('procurement.toast.supplierRemoved', { name: invite.supplier.name, number: rfq.number })),
      onError: (e) => toast.error(errorMessage(e)),
      onSettled: () => setRemoving(null),
    })
  }

  const history = rfq.history?.length
    ? historyTimeline(rfq.history)
    : [
        { label: t('procurement.history.draft'), at: rfq.created_at, who: rfq.created_by?.name ?? null, note: null },
        rfq.sent_at ? { label: t('procurement.history.sent'), at: rfq.sent_at, who: null, note: null } : null,
        rfq.closed_at ? { label: t('procurement.history.closed'), at: rfq.closed_at, who: null, note: null } : null,
        rfq.awarded_at ? { label: t('procurement.history.awarded'), at: rfq.awarded_at, who: null, note: null } : null,
        rfq.cancelled_at ? { label: t('procurement.history.cancelled'), at: rfq.cancelled_at, who: null, note: null } : null,
      ].filter((e) => e !== null)
  const requisition = rfq.requisition

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <PagePart id="header">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <PageItem id="back"><Button asChild variant="ghost" size="icon" aria-label={t('procurement.rfqs.back')}><Link to="/purchasing/rfqs"><ArrowLeftIcon /></Link></Button></PageItem>
            <h1 className="font-heading text-2xl font-semibold tracking-tight">{rfq.number}</h1>
            <PageItem id="status"><Badge variant={status.variant}>{status.label}</Badge></PageItem>
          </div>
          {(canCancel || canClose || canAward) && (
            <PageItems className="flex flex-wrap gap-2">
              {canCancel && <PageItem id="cancel">{(words) => <Button variant="outline" onClick={() => setConfirm('cancel')}><XCircleIcon data-icon="inline-start" /> {words(t('procurement.rfqs.cancel'))}</Button>}</PageItem>}
              {canClose && <PageItem id="close">{(words) => <Button variant="outline" onClick={() => setConfirm('close')}><LockIcon data-icon="inline-start" /> {words(t('procurement.rfqs.closeWithoutAward'))}</Button>}</PageItem>}
              {canAward && <PageItem id="award">{(words) => <Button disabled={!comparison.data} onClick={() => setAwarding(true)}><AwardIcon data-icon="inline-start" /> {words(t('procurement.rfqs.award'))}</Button>}</PageItem>}
            </PageItems>
          )}
        </div>
      </PagePart>

      <PagePart id="details">
        <Card>
          <CardContent className="pt-6">
            <PageFields as="dl" className="grid gap-3 text-sm sm:grid-cols-4">
              <PageItem id="title">{(words) => <Field label={words(t('procurement.field.title'))} className="sm:col-span-2">{rfq.title}</Field>}</PageItem>
              <PageItem id="store">{(words) => <Field label={words(t('procurement.rfqs.deliverTo'))}>{rfq.store?.name ?? '—'}</Field>}</PageItem>
              <PageItem id="dates">{(words) => <Field label={words(t('procurement.rfqs.replyNeeded'))}>{rfq.reply_by ?? '—'} / {rfq.needed_by ?? '—'}</Field>}</PageItem>
              {requisition && (
                <PageItem id="requisition">
                  {(words) => (
                    <Field label={words(t('procurement.rfqs.requisition'))}>
                      <Link to={`/purchasing/requisitions/${requisition.id}`} className="font-mono underline-offset-4 hover:underline">{requisition.number}</Link>
                    </Field>
                  )}
                </PageItem>
              )}
              {rfq.notes && <PageItem id="notes">{(words) => <Field label={words(t('procurement.field.notes'))} className="sm:col-span-3">{rfq.notes}</Field>}</PageItem>}
            </PageFields>
          </CardContent>
        </Card>
      </PagePart>

      <PageLayout className="grid gap-6 lg:grid-cols-3">
        <PageLayout className="flex flex-col gap-6 lg:col-span-2">
          <PagePart id="lines">
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={t('procurement.requestedItems')}>
                <TableHeader>
                  <TableRow>
                    <TableHead column="product">{t('procurement.col.product')}</TableHead>
                    <TableHead column="quantity" className="text-right">{t('procurement.col.quantity')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(rfq.lines ?? []).map((l) => (
                    <TableRow key={l.id}>
                      <TableCell column="product">
                        <div className="font-medium">{variantDisplayName(l.variant)}</div>
                        <div className="font-mono text-xs text-muted-foreground">{l.variant?.sku}</div>
                      </TableCell>
                      <TableCell column="quantity" className="text-right font-mono">{trimDecimal(l.quantity)} {l.variant?.unit_code ?? l.variant?.unit}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </PagePart>
          {(rfq.purchase_orders ?? []).length > 0 && (
            <PagePart id="orders">
              <Card>
                <CardHead title={t('procurement.rfqs.purchaseOrders')} />
                <CardContent>
                  <ul className="flex flex-col gap-2 text-sm" aria-label={t('procurement.rfqs.awardedAria')}>
                    {(rfq.purchase_orders ?? []).map((po) => (
                      <li key={po.id} className="flex flex-wrap items-center gap-2">
                        <Link to={`/purchasing/orders/${po.id}`} className="font-mono underline-offset-4 hover:underline">{po.number}</Link>
                        {po.supplier && <span className="text-muted-foreground">{po.supplier.name}</span>}
                        {po.status && <Badge variant={statusBadge(PO_STATUS, po.status).variant}>{poStatusLabel(po.status)}</Badge>}
                        {po.total && <span className="ml-auto font-mono">{money(po.total, po.currency ?? rfq.currency)}</span>}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </PagePart>
          )}
        </PageLayout>
        <PageLayout className="flex flex-col gap-6">
          <PagePart id="invited">
            <SuppliersCard
              rfq={rfq}
              manage={rfq.can_record_quotes ?? manage}
              canRemove={(invite) => canRemoveInvite(rfq, invite, manage)}
              onRecord={setQuoting}
              onDecline={setDeclining}
              onRemove={setRemoving}
              onInvite={rfq.status === 'sent' && (rfq.can_invite ?? manage) ? () => setInviting(true) : undefined}
            />
          </PagePart>
          <PagePart id="history">
            <Card>
              <CardHead title={t('procurement.requisitions.history')} />
              <CardContent><Timeline entries={history} timeZone={timeZone} label={t('procurement.rfqs.historyAria')} /></CardContent>
            </Card>
          </PagePart>
        </PageLayout>
      </PageLayout>

      {showComparison && (
        <PagePart id="comparison">
          <section aria-labelledby="comparison-heading" className="flex flex-col gap-3">
            <PageItem id="heading">{(words) => <h2 id="comparison-heading" className="text-lg font-semibold">{words(t('procurement.rfqs.comparison'))}</h2>}</PageItem>
            {comparison.isPending ? (
              <LoadingState rows={3} label={t('procurement.rfqs.loadingComparison')} />
            ) : comparison.error ? (
              <ErrorState error={comparison.error} onRetry={() => comparison.refetch()} />
            ) : (
              <ComparisonMatrix comparison={comparison.data} currency={rfq.currency ?? me.organization?.base_currency} />
            )}
          </section>
        </PagePart>
      )}

      {inviting && <InviteDialog rfq={rfq} onClose={() => setInviting(false)} />}
      {quoting && <QuoteDialog key={quoting.id} rfq={rfq} invite={quoting} onClose={() => setQuoting(null)} />}
      {awarding && comparison.data && <AwardDialog rfq={rfq} comparison={comparison.data} onClose={() => setAwarding(false)} />}
      <ConfirmDialog
        open={declining !== null}
        onOpenChange={(open) => !open && setDeclining(null)}
        title={t('procurement.rfqs.declineTitle', { name: declining?.supplier.name ?? t('procurement.supplierFallback') })}
        description={t('procurement.rfqs.declineDescription')}
        confirmLabel={t('procurement.rfqs.declineConfirm')}
        pending={record.isPending}
        onConfirm={() => declining && decline(declining)}
      />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={t('procurement.confirm.removeSupplierTitle', { name: removing?.supplier.name ?? t('procurement.supplierFallback'), number: rfq.number })}
        description={rfq.status === 'draft' ? t('procurement.confirm.removeSupplierDraft') : t('procurement.rfqs.removeSent')}
        confirmLabel={t('procurement.confirm.removeSupplier')}
        destructive
        pending={removeSupplier.isPending}
        onConfirm={() => removing && remove(removing)}
      />
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm === 'close' ? t('procurement.rfqs.closeTitle', { number: rfq.number }) : t('procurement.confirm.cancelTitle', { number: rfq.number })}
        description={confirm === 'close' ? t('procurement.rfqs.closeDescription') : t('procurement.rfqs.cancelDescription')}
        confirmLabel={confirm === 'close' ? t('procurement.rfqs.closeConfirm') : t('procurement.rfqs.cancel')}
        destructive={confirm === 'cancel'}
        pending={action.isPending}
        onConfirm={() => confirm && run(confirm)}
      />
    </div>
  )
}

/** /purchasing/rfqs/new and /purchasing/rfqs/:rfqId */
export function RfqPage() {
  const { rfqId } = useParams()
  const can = useCan()
  const t = useT()
  const { data, error, isPending, refetch } = useRfqQuery(rfqId)

  if (!rfqId) return <RfqForm key="new" />
  if (isPending) return <PagePart id="lines"><LoadingState rows={6} label={t('procurement.rfqs.loadingOne')} /></PagePart>
  if (error) return <PagePart id="lines"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>

  return data.status === 'draft' && can(PROCUREMENT_PERMISSIONS.manage) ? <RfqForm key={data.id} rfq={data} /> : <RfqView rfq={data} />
}

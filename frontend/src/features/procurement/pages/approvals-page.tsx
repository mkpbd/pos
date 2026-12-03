import { useState } from 'react'
import { Link } from 'react-router'
import { BanIcon, CheckIcon, Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { APPROVE_WRITE_OFF_PERMISSION, useAdjustmentDecisionMutation } from '@/features/inventory/batch-api'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { PURCHASING_TABS } from '@/features/inventory/sections'
import { useIdempotencyKey } from '@/features/returns/api'
import {
  approvalsListQuery,
  PROCUREMENT_PERMISSIONS,
  useApprovalsQuery,
  usePurchaseOrderApprovalMutation,
  useRequisitionActionMutation,
  type ApprovalItem,
  type ApprovalKind,
} from '@/features/procurement/api'
import { mayApprove } from '@/features/procurement/procurement'
import { ApprovalLevelBadge, ReasonDialog } from '@/features/procurement/components/shared'
import { formatDateTime } from '@/features/web-orders/orders'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'

type Filter = 'all' | ApprovalKind


const DOC_PATHS: Record<ApprovalKind, string> = { requisition: '/purchasing/requisitions', purchase_order: '/purchasing/orders', write_off: '/inventory/adjustments' }
const docPath = (item: ApprovalItem): string => `${DOC_PATHS[item.kind]}/${item.id}`

/** /purchasing/approvals — requisitions and purchase orders waiting for the current user's decision. */
export function ApprovalsPage() {
  const me = useAuth()
  const can = useCan()
  const { t, money } = useI18n()
  const timeZone = me.organization?.timezone
  const currency = me.organization?.base_currency
  const [filter, setFilter] = useState<Filter>('all')
  const [page, setPage] = useState(1)
  const query = approvalsListQuery({ kind: filter })
  const { data, error, isPending, refetch } = useApprovalsQuery({ ...query, page })
  const [busy, setBusy] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState<ApprovalItem | null>(null)
  const [rejectError, setRejectError] = useState<string | null>(null)
  const requisitionAction = useRequisitionActionMutation()
  const orderAction = usePurchaseOrderApprovalMutation()
  const writeOffAction = useAdjustmentDecisionMutation()
  const approveKey = useIdempotencyKey()
  const rejectKey = useIdempotencyKey()
  const mayApproveWriteOffs = can(APPROVE_WRITE_OFF_PERMISSION)

  // Own documents never show up as approvable here, even if the API lists them.
  const shown = (data?.items ?? []).filter((i) => (filter === 'all' || i.kind === filter)
    && mayApprove({ approval_level: i.level, owner: i.requested_by, ...(i.kind === 'write_off' ? { can_approve: mayApproveWriteOffs } : {}) }, me, can))
  const count = (kind: ApprovalKind): number | null => data?.counts?.[kind] ?? null
  const total = data?.counts ? (data.counts.requisition ?? 0) + (data.counts.purchase_order ?? 0) + (data.counts.write_off ?? 0) : null
  const tabs: Filter[] = mayApproveWriteOffs ? ['all', 'requisition', 'purchase_order', 'write_off'] : ['all', 'requisition', 'purchase_order']

  const decide = (item: ApprovalItem, decision: 'approve' | 'reject', reason?: string) => {
    const payload = { id: item.id, action: decision, reason }
    const key = decision === 'approve' ? approveKey : rejectKey
    const idempotencyKey = key.keyFor({ kind: item.kind, ...payload })
    setBusy(`${item.kind}:${item.id}`)
    setRejectError(null)
    const callbacks = {
      onSuccess: () => {
        key.settle()
        setRejecting(null)
        toast.success(t(decision === 'approve' ? 'procurement.toast.approved' : 'procurement.toast.rejected', { number: item.number }))
      },
      onError: (e: Error) => {
        key.settle(e)
        if (decision === 'reject') setRejectError(errorMessage(e))
        else toast.error(errorMessage(e))
      },
      onSettled: () => setBusy(null),
    }
    if (item.kind === 'requisition') requisitionAction.mutate({ ...payload, idempotencyKey }, callbacks)
    else if (item.kind === 'write_off') writeOffAction.mutate({ ...payload, idempotencyKey }, callbacks)
    else orderAction.mutate({ ...payload, idempotencyKey }, callbacks)
  }

  const canOpen = (item: ApprovalItem) => item.kind === 'requisition' || can(item.kind === 'write_off' ? 'inventory.view' : PROCUREMENT_PERMISSIONS.view)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('procurement.page.title')}
        description={t('procurement.approvals.description')}
        actions={<ExportMenu list="approvals" title={t('procurement.approvals.export')} query={query} disabled={!data?.items.length} />}
      />
      <SectionTabs tabs={PURCHASING_TABS} label={t('procurement.page.sections')} />
      <div className="overflow-x-auto">
        <Tabs value={filter} onValueChange={(v) => { setFilter(v as Filter); setPage(1) }}>
          <TabsList aria-label={t('procurement.approvals.typeAria')}>
            {tabs.map((k) => {
              const n = k === 'all' ? total : count(k)
              return (
                <TabsTrigger key={k} value={k} className="gap-1.5">
                  {t(`procurement.approvals.tab.${k}`)}
                  {n !== null && <span className="rounded-full bg-background/80 px-1.5 text-xs tabular-nums text-muted-foreground" data-testid={`count-${k}`}>{n}</span>}
                </TabsTrigger>
              )
            })}
          </TabsList>
        </Tabs>
      </div>
      {isPending ? (
        <LoadingState rows={4} label={t('procurement.approvals.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : shown.length === 0 ? (
        <EmptyState title={t('procurement.approvals.emptyTitle')} description={t('procurement.approvals.emptyDescription')} />
      ) : (
        <>
        <div className="overflow-x-auto rounded-md border">
          <Table aria-label={t('procurement.approvals.export')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('procurement.approvals.col.document')}</TableHead>
                <TableHead className="hidden md:table-cell">{t('procurement.approvals.col.branchSupplier')}</TableHead>
                <TableHead className="hidden sm:table-cell">{t('procurement.field.requestedBy')}</TableHead>
                <TableHead className="text-right">{t('procurement.approvals.col.amount')}</TableHead>
                <TableHead className="text-right"><span className="sr-only">{t('procurement.approvals.col.decision')}</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((item) => {
                const rowBusy = busy === `${item.kind}:${item.id}`
                return (
                  <TableRow key={`${item.kind}:${item.id}`}>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2">
                        {canOpen(item) ? (
                          <Link to={docPath(item)} className="font-mono text-sm underline-offset-4 hover:underline">{item.number}</Link>
                        ) : (
                          <span className="font-mono text-sm">{item.number}</span>
                        )}
                        <Badge variant="outline">{t(`procurement.approvals.kind.${item.kind}`)}</Badge>
                        <ApprovalLevelBadge level={item.level} />
                      </div>
                      <div className="text-xs text-muted-foreground">{t('procurement.approvals.submitted', { time: formatDateTime(item.submitted_at, timeZone) })}</div>
                    </TableCell>
                    <TableCell className="hidden text-sm md:table-cell">
                      {[item.branch?.name, item.store?.name].filter(Boolean).join(' · ') || '—'}
                      {item.supplier && <div className="text-xs text-muted-foreground">{item.supplier.name}</div>}
                    </TableCell>
                    <TableCell className="hidden text-sm sm:table-cell">{item.requested_by?.name ?? '—'}</TableCell>
                    <TableCell className="text-right font-mono whitespace-nowrap">{item.amount === '' ? '—' : money(item.amount, item.currency ?? currency)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="outline" aria-label={t('procurement.approvals.rejectAria', { number: item.number })} disabled={rowBusy} onClick={() => { setRejectError(null); setRejecting(item) }}>
                          <BanIcon data-icon="inline-start" /> <span className="hidden sm:inline">{t('procurement.approvals.reject')}</span>
                        </Button>
                        <Button size="sm" aria-label={t('procurement.approvals.approveAria', { number: item.number })} disabled={rowBusy} onClick={() => decide(item, 'approve')}>
                          {rowBusy ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <CheckIcon data-icon="inline-start" />} <span className="hidden sm:inline">{t('procurement.approvals.approve')}</span>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
        <PaginationBar pagination={data.pagination} onPageChange={setPage} />
        </>
      )}
      <ReasonDialog
        key={rejecting ? `${rejecting.kind}:${rejecting.id}` : 'closed'}
        open={rejecting !== null}
        onOpenChange={(open) => !open && setRejecting(null)}
        title={rejecting ? t('procurement.approvals.rejectTitle', { number: rejecting.number }) : t('procurement.approvals.reject')}
        description={rejecting?.kind === 'purchase_order' ? t('procurement.approvals.rejectOrder') : t('procurement.approvals.rejectRequester')}
        confirmLabel={t('procurement.approvals.reject')}
        pending={busy !== null}
        error={rejectError}
        onConfirm={(reason) => rejecting && decide(rejecting, 'reject', reason)}
      />
    </div>
  )
}

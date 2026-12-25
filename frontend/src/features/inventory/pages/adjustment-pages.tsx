import { useRef, useState, type BaseSyntheticEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { Controller, useForm, useWatch, type DefaultValues } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeftIcon, BanIcon, CheckIcon, Loader2Icon, PlusIcon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { FormField } from '@/components/common/form-field'
import { emptyLine } from '@/components/common/line-values'
import { LinesEditor } from '@/components/common/lines-editor'
import { ExportMenu } from '@/components/common/export-menu'
import { PageTitle } from '@/components/common/page-head'
import { PageHeader } from '@/components/common/page-header'
import { PageFields, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { StoreSelect } from '@/components/common/store-select'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import {
  ADJUSTMENT_STATUS, REASON_LABELS, useAdjustmentQuery, useAdjustmentsQuery, usePostAdjustmentMutation, variantLabel,
  type Adjustment, type AdjustmentReason, type AdjustmentStatus, type UserRef,
} from '@/features/inventory/api'
import { APPROVE_WRITE_OFF_PERMISSION, prefillLine, prefillOf, useAdjustmentDecisionMutation } from '@/features/inventory/batch-api'
import { BatchLink } from '@/features/inventory/components/batch-link'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { ReasonDialog } from '@/features/procurement/components/shared'
import { useIdempotencyKey } from '@/features/returns/api'
import { ApiError } from '@/lib/api/client'
import { INVENTORY_TABS } from '@/features/inventory/sections'
import { useListFilters } from '@/features/purchasing/list-filters'
import { handleLinesError, linesSchema, toApiLine, toCountApiLine } from '@/features/inventory/lines'
import { errorMessage } from '@/i18n/api-errors'
import { enumLabel } from '@/i18n/labels'
import type { AdminTranslate } from '@/i18n/types'
import { useI18n, useT } from '@/i18n/use-i18n'
import { trimDecimal } from '@/lib/money'

const STATUS_FILTERS: (AdjustmentStatus | 'all')[] = ['all', ...(Object.keys(ADJUSTMENT_STATUS) as AdjustmentStatus[])]

const statusLabel = (t: AdminTranslate, status: AdjustmentStatus) => enumLabel(t, 'inventory.adjustments.status', status, ADJUSTMENT_STATUS[status].label)
const reasonLabel = (t: AdminTranslate, reason: AdjustmentReason) => enumLabel(t, 'inventory.reason', reason, REASON_LABELS[reason])

function StatusBadge({ status }: { status: AdjustmentStatus | undefined }) {
  const t = useT()
  const s = ADJUSTMENT_STATUS[status ?? 'posted']
  return <Badge variant={s.variant}>{statusLabel(t, status ?? 'posted')}</Badge>
}

export function AdjustmentsPage() {
  const { t, dateTime } = useI18n()
  const can = useCan()
  // UX-IN-04: status, reason and page live in the URL, so Back from an adjustment keeps them.
  const filters = useListFilters(['status', 'reason'] as const)
  const status = filters.values.status || 'all'
  const { data, error, isPending, refetch } = useAdjustmentsQuery({ page: filters.page, ...filters.query })
  // SC6: write-offs waiting for a decision (the count only).
  const mayApprove = can(APPROVE_WRITE_OFF_PERMISSION)
  const pending = useAdjustmentsQuery({ status: 'pending_approval', per_page: 1 }, mayApprove).data?.pagination.total ?? 0

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('inventory.title')}
        description={t('inventory.adjustments.description')}
        actions={
          <>
            <PageItem id="export"><ExportMenu list="adjustments" title={t('inventory.export.adjustments')} query={filters.query} disabled={!data?.items.length} /></PageItem>
            {can('inventory.adjust') && <PageItem id="create">{(words) => <Button asChild><Link to="/inventory/adjustments/new"><PlusIcon data-icon="inline-start" /> {words(t('inventory.newAdjustment'))}</Link></Button>}</PageItem>}
          </>
        }
      />
      <SectionTabs tabs={INVENTORY_TABS} label={t('inventory.sections')} />
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-center gap-3">
          <PageItem id="status">
            <div className="w-56">
              <Select value={status} onValueChange={(v) => filters.set({ status: v === 'all' ? '' : v })}>
                <SelectTrigger className="w-full" aria-label={t('inventory.col.status')}><SelectValue /></SelectTrigger>
                <SelectContent>{STATUS_FILTERS.map((o) => <SelectItem key={o} value={o}>{o === 'all' ? t('inventory.adjustments.allStatuses') : statusLabel(t, o)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </PageItem>
          <PageItem id="reason">
            <div className="w-56">
              <Select value={filters.values.reason || 'all'} onValueChange={(v) => filters.set({ reason: v === 'all' ? '' : v })}>
                <SelectTrigger className="w-full" aria-label={t('inventory.col.reason')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('inventory.adjustments.allReasons')}</SelectItem>
                  {REASONS.map((r) => <SelectItem key={r} value={r}>{reasonLabel(t, r)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </PageItem>
          {mayApprove && pending > 0 && status !== 'pending_approval' && (
            <PageItem id="waiting">
              <Button variant="outline" size="sm" onClick={() => filters.set({ status: 'pending_approval' })}>
                {t('inventory.adjustments.waiting', { count: pending })}
              </Button>
            </PageItem>
          )}
        </PageItems>
      </PagePart>
      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={5} label={t('inventory.adjustments.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          filters.filtered
            ? <EmptyState title={t('purchasing.filter.noMatch')} action={<Button variant="outline" onClick={filters.clear}>{t('purchasing.filter.clear')}</Button>} />
            : <EmptyState title={t('inventory.adjustments.empty')} description={t('inventory.adjustments.emptyHint')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="number">{t('inventory.col.number')}</TableHead>
                    <TableHead column="reason">{t('inventory.col.reason')}</TableHead>
                    <TableHead column="store">{t('inventory.col.store')}</TableHead>
                    <TableHead column="status">{t('inventory.col.status')}</TableHead>
                    <TableHead column="lines" className="text-right">{t('inventory.col.lines')}</TableHead>
                    <TableHead column="posted" className="hidden md:table-cell">{t('inventory.col.posted')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell column="number" className="font-mono text-sm">
                        <Link to={`/inventory/adjustments/${a.id}`} className="underline-offset-4 hover:underline">{a.number}</Link>
                      </TableCell>
                      <TableCell column="reason"><Badge variant="outline">{reasonLabel(t, a.reason)}</Badge></TableCell>
                      <TableCell column="store" className="text-sm">{a.store?.name}</TableCell>
                      <TableCell column="status"><StatusBadge status={a.status} /></TableCell>
                      <TableCell column="lines" className="text-right">{a.lines_count}</TableCell>
                      <TableCell column="posted" className="hidden text-sm text-muted-foreground md:table-cell">{dateTime(a.created_at)}</TableCell>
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

const REASONS = Object.keys(REASON_LABELS) as AdjustmentReason[]
const LINE_OPTIONS = { signed: true, cost: 'optional', batch: 'signed', serials: 'signed' } as const
/** Reason "Stock count" (Q1 §1): lines carry the counted quantity; the server posts the difference. */
const COUNT_OPTIONS = { count: true, cost: 'optional', batch: 'out' } as const

const header = {
  store_id: z.string({ error: 'inventory.validation.store' }).min(1, 'inventory.validation.store'),
  // UX-IN-01: no reason is preselected, so one must be chosen (found stock posted as "opening" goes to opening equity).
  reason: z.enum(REASONS as [AdjustmentReason, ...AdjustmentReason[]], { error: 'inventory.validation.reason' }),
  note: z.string().max(1000),
}
const schema = z.object({ ...header, lines: linesSchema(LINE_OPTIONS) })
const countSchema = z.object({ ...header, lines: linesSchema(COUNT_OPTIONS) })
type Values = z.infer<typeof schema>

const signedResolver = zodResolver(schema)
const countResolver = zodResolver(countSchema)

function reasonHint(t: AdminTranslate, reason: AdjustmentReason | undefined): string | undefined {
  if (!reason) return undefined
  if (reason === 'count') return t('inventory.adjustments.hint.count')
  if (reason === 'opening') return t('inventory.adjustments.hint.opening')
  if (['damage', 'expiry', 'theft'].includes(reason)) return t('inventory.adjustments.hint.removes')
  return t('inventory.adjustments.hint.signed')
}

/** SC6: a write-off from the near-expiry list arrives with its store, batch and quantity (reason Expiry). */
function defaultsFrom(state: unknown): DefaultValues<Values> {
  const p = prefillOf(state)
  if (!p) return { store_id: '', reason: undefined, note: '', lines: [emptyLine()] }
  return { store_id: p.store_id, reason: 'expiry', note: '', lines: [prefillLine(p, `-${trimDecimal(p.quantity)}`)] }
}

export function NewAdjustmentPage() {
  const t = useT()
  const navigate = useNavigate()
  const location = useLocation()
  const post = usePostAdjustmentMutation()
  const form = useForm<Values>({
    resolver: (values, context, options) => (values.reason === 'count' ? countResolver : signedResolver)(values, context, options),
    defaultValues: defaultsFrom(location.state),
  })
  const { errors, isDirty } = form.formState
  const [storeId, reason] = useWatch({ control: form.control, name: ['store_id', 'reason'] })
  const counting = reason === 'count'
  // UX-IN-02: asks before typed lines are lost; the page's own move after posting passes.
  const leavingRef = useRef(false)

  // An event handler, not a render-time call: the post's callbacks set leavingRef.
  const onSubmit = (event?: BaseSyntheticEvent) => form.handleSubmit((values) =>
    post.mutate(
      { store_id: values.store_id, reason: values.reason, note: values.note.trim() || null, lines: values.lines.map((l) => (values.reason === 'count' ? toCountApiLine(l, COUNT_OPTIONS) : toApiLine(l, LINE_OPTIONS))) },
      {
        onSuccess: (adjustment) => {
          leavingRef.current = true
          if (adjustment.status === 'pending_approval') {
            toast.info(t('inventory.adjustments.pendingToast', { number: adjustment.number, notice: t('inventory.adjustments.pendingNotice') }))
            navigate(`/inventory/adjustments/${adjustment.id}`)
            return
          }
          toast.success(t('inventory.adjustments.posted', { number: adjustment.number }))
          navigate(values.reason === 'count' ? `/inventory/adjustments/${adjustment.id}` : '/inventory/adjustments')
        },
        onError: (error) => handleLinesError(error, form.setError, ['store_id', 'reason', 'note', 'lines'], values.lines),
      },
    ),
  )(event)

  return (
    <form onSubmit={onSubmit} noValidate className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label={t('inventory.adjustments.back')}><Link to="/inventory/adjustments"><ArrowLeftIcon /></Link></Button>
        <h1 className="font-heading text-2xl font-semibold tracking-tight"><PageTitle>{t('inventory.adjustments.newTitle')}</PageTitle></h1>
      </div>
      <UnsavedGuard when={isDirty} leavingRef={leavingRef} />
      <p className="-mb-3 text-sm text-muted-foreground">{t('common.requiredNote')}</p>

      <Card>
        <CardHeader><CardTitle>{t('inventory.details')}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('inventory.col.store')} error={errors.store_id?.message} required>
            <Controller control={form.control} name="store_id" render={({ field }) => <StoreSelect value={field.value || null} onChange={field.onChange} invalid={!!errors.store_id} />} />
          </FormField>
          <FormField label={t('inventory.col.reason')} error={errors.reason?.message} hint={reasonHint(t, reason)} required>
            <Controller control={form.control} name="reason" render={({ field }) => (
              <Select value={field.value ?? ''} onValueChange={field.onChange}>
                <SelectTrigger className="w-full" aria-label={t('inventory.col.reason')} aria-invalid={!!errors.reason || undefined}><SelectValue placeholder={t('inventory.adjustments.chooseReason')} /></SelectTrigger>
                <SelectContent>{REASONS.map((r) => <SelectItem key={r} value={r}>{reasonLabel(t, r)}</SelectItem>)}</SelectContent>
              </Select>
            )} />
          </FormField>
          <FormField label={t('inventory.note')} error={errors.note?.message} className="sm:col-span-2"><Textarea rows={2} {...form.register('note')} /></FormField>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t('inventory.col.lines')}</CardTitle></CardHeader>
        <CardContent>
          <LinesEditor control={form.control} register={form.register} setValue={form.setValue} errors={errors} config={{ ...(counting ? COUNT_OPTIONS : LINE_OPTIONS), storeId, stockedOnly: true }} />
          <p className="mt-2 text-xs text-muted-foreground">
            {counting
              ? t('inventory.adjustments.countCostHint')
              : t('inventory.adjustments.costHint')}
          </p>
        </CardContent>
      </Card>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => navigate('/inventory/adjustments')}>{t('common.cancel')}</Button>
        <Button type="submit" disabled={post.isPending}>
          {post.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {t('inventory.adjustments.post')}
        </Button>
      </div>
    </form>
  )
}

/** /inventory/adjustments/:adjustmentId — the posted lines; stock counts show counted vs system. */
export function AdjustmentPage() {
  const t = useT()
  const { adjustmentId } = useParams()
  const { data, error, isPending, refetch } = useAdjustmentQuery(adjustmentId)

  if (isPending) return <PagePart id="lines"><LoadingState rows={5} label={t('inventory.adjustments.loadingOne')} /></PagePart>
  if (error) return <PagePart id="lines"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>

  return <AdjustmentView adjustment={data} />
}

const personName = (ref: UserRef | undefined): string | null => (ref && typeof ref === 'object' ? ref.name : null)

/** SC6: approve (posts it now, re-checking stock) or reject a write-off waiting for approval. */
function ApprovalActions({ adjustment }: { adjustment: Adjustment }) {
  const t = useT()
  const me = useAuth()
  const decide = useAdjustmentDecisionMutation()
  const key = useIdempotencyKey()
  const [rejecting, setRejecting] = useState(false)
  const [rejectError, setRejectError] = useState<string | null>(null)
  const creator = adjustment.created_by && typeof adjustment.created_by === 'object' ? adjustment.created_by.id : adjustment.created_by
  const own = !!creator && creator === me.user.id

  const run = (action: 'approve' | 'reject', reason?: string) => {
    const payload = { id: adjustment.id, action, reason }
    setRejectError(null)
    decide.mutate({ ...payload, idempotencyKey: key.keyFor(payload) }, {
      onSuccess: () => {
        key.settle()
        toast.success(action === 'approve' ? t('inventory.adjustments.approved', { number: adjustment.number }) : t('inventory.adjustments.rejected', { number: adjustment.number }))
        setRejecting(false)
      },
      onError: (error) => {
        key.settle(error)
        const message = error instanceof ApiError ? errorMessage(error) : t('inventory.tryAgain')
        if (action === 'reject') setRejectError(message)
        else toast.error(t('inventory.adjustments.notApproved', { message }))
      },
    })
  }

  return (
    <>
      {own ? (
        <PageItem id="own">{(words) => <p className="text-sm text-muted-foreground">{words(t('inventory.adjustments.own'))}</p>}</PageItem>
      ) : (
        <PageItems className="flex gap-2">
          <PageItem id="reject">{(words) => <Button variant="outline" disabled={decide.isPending} onClick={() => setRejecting(true)}><BanIcon data-icon="inline-start" /> {words(t('inventory.reject'))}</Button>}</PageItem>
          <PageItem id="approve">
            {(words) => (
              <Button disabled={decide.isPending} onClick={() => run('approve')}>
                {decide.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <CheckIcon data-icon="inline-start" />} {words(t('inventory.approve'))}
              </Button>
            )}
          </PageItem>
        </PageItems>
      )}
      <ReasonDialog
        key={rejecting ? 'reject' : 'closed'}
        open={rejecting}
        onOpenChange={(open) => !open && setRejecting(false)}
        title={t('inventory.adjustments.rejectTitle', { number: adjustment.number })}
        description={t('inventory.adjustments.rejectDescription')}
        confirmLabel={t('inventory.reject')}
        pending={decide.isPending}
        error={rejectError}
        onConfirm={(reason) => run('reject', reason)}
      />
    </>
  )
}

function AdjustmentView({ adjustment }: { adjustment: Adjustment }) {
  const { t, money, dateTime } = useI18n()
  const can = useCan()
  const lines = adjustment.lines ?? []
  const counted = lines.some((l) => l.counted_quantity != null)
  const withCost = lines.some((l) => l.unit_cost !== null)
  const status = adjustment.status ?? 'posted'

  return (
    <PageLayout className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PagePart id="header">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <PageItem id="back"><Button asChild variant="ghost" size="icon" aria-label={t('inventory.adjustments.back')}><Link to="/inventory/adjustments"><ArrowLeftIcon /></Link></Button></PageItem>
            <h1 className="font-heading text-2xl font-semibold tracking-tight">{t('inventory.adjustments.heading', { number: adjustment.number })}</h1>
            <PageItem id="reason"><Badge variant="outline">{reasonLabel(t, adjustment.reason)}</Badge></PageItem>
            <PageItem id="status"><StatusBadge status={adjustment.status} /></PageItem>
          </div>
          {status === 'pending_approval' && can(APPROVE_WRITE_OFF_PERMISSION) && <ApprovalActions adjustment={adjustment} />}
        </div>
      </PagePart>
      <PagePart id="notice">
        {status === 'pending_approval' && <PageItem id="pending">{(words) => <p role="status" className="rounded-md bg-warning/18 p-3 text-sm text-warning-soft-foreground">{words(t('inventory.adjustments.pendingNotice'))}</p>}</PageItem>}
        {status === 'rejected' && (
          <PageItem id="rejected">
            <p className="rounded-md bg-destructive/15 p-3 text-sm text-destructive-soft-foreground">
              {personName(adjustment.rejected_by) ? t('inventory.adjustments.rejectedBy', { name: personName(adjustment.rejected_by) ?? '', reason: adjustment.rejection_reason ?? '—' }) : t('inventory.adjustments.rejectedNote', { reason: adjustment.rejection_reason ?? '—' })}
            </p>
          </PageItem>
        )}
      </PagePart>
      <PagePart id="details">
        <Card>
          <CardContent className="pt-6">
            <PageFields as="dl" className="grid gap-3 text-sm sm:grid-cols-3">
              <PageItem id="store">{(words) => <div><dt className="text-muted-foreground">{words(t('inventory.col.store'))}</dt><dd>{adjustment.store?.name ?? '—'}</dd></div>}</PageItem>
              <PageItem id="posted">{(words) => <div><dt className="text-muted-foreground">{status === 'posted' ? words(t('inventory.col.posted')) : t('inventory.saved')}</dt><dd>{dateTime(adjustment.created_at)}{personName(adjustment.created_by) && ` · ${personName(adjustment.created_by)}`}</dd></div>}</PageItem>
              {adjustment.value != null && <PageItem id="value">{(words) => <div><dt className="text-muted-foreground">{words(t('inventory.col.valueAtCost'))}</dt><dd className="font-mono">{money(adjustment.value)}</dd></div>}</PageItem>}
              {adjustment.note && <PageItem id="note">{(words) => <div className="sm:col-span-3"><dt className="text-muted-foreground">{words(t('inventory.note'))}</dt><dd className="whitespace-pre-line">{adjustment.note}</dd></div>}</PageItem>}
            </PageFields>
          </CardContent>
        </Card>
      </PagePart>
      <PagePart id="lines">
        <div className="overflow-x-auto rounded-md border">
          <Table aria-label={t('inventory.adjustments.lines')}>
            <TableHeader>
              <TableRow>
                <TableHead column="product">{t('inventory.col.product')}</TableHead>
                <TableHead column="batch" className="hidden sm:table-cell">{t('inventory.col.batch')}</TableHead>
                {counted && <TableHead column="counted" className="text-right">{t('inventory.adjustments.counted')}</TableHead>}
                {counted && <TableHead column="system" className="text-right">{t('inventory.adjustments.system')}</TableHead>}
                <TableHead column={counted ? 'difference' : 'change'} className="text-right">{counted ? t('inventory.lines.difference') : t('inventory.col.change')}</TableHead>
                {withCost && <TableHead column="unit_cost" className="hidden text-right md:table-cell">{t('inventory.lines.unitCost')}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.map((l) => {
                const negative = l.quantity.trim().startsWith('-')
                return (
                  <TableRow key={l.id}>
                    <TableCell column="product">
                      <div className="font-medium">{variantLabel(l.variant)}</div>
                      <div className="font-mono text-xs text-muted-foreground">{l.variant?.sku}</div>
                    </TableCell>
                    <TableCell column="batch" className="hidden text-sm sm:table-cell">{l.batch ? <><BatchLink id={l.batch.id}>{l.batch.batch_number}</BatchLink>{l.batch.expires_on ? ` · ${t('inventory.lines.exp', { date: l.batch.expires_on })}` : ''}</> : '—'}</TableCell>
                    {counted && <TableCell column="counted" className="text-right font-mono">{l.counted_quantity != null ? trimDecimal(l.counted_quantity) : '—'}</TableCell>}
                    {counted && <TableCell column="system" className="text-right font-mono">{l.system_quantity != null ? trimDecimal(l.system_quantity) : '—'}</TableCell>}
                    <TableCell column={counted ? 'difference' : 'change'} className={negative ? 'text-right font-mono text-destructive-soft-foreground' : 'text-right font-mono text-success-soft-foreground'}>
                      {negative ? '−' : '+'}{trimDecimal(l.quantity.replace('-', ''))} {l.variant?.unit_code}
                    </TableCell>
                    {withCost && <TableCell column="unit_cost" className="hidden text-right font-mono md:table-cell">{l.unit_cost !== null ? money(l.unit_cost, undefined, 4) : '—'}</TableCell>}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
        {counted && <PageItem id="system_hint">{(words) => <p className="text-xs text-muted-foreground">{words(t('inventory.adjustments.systemHint'))}</p>}</PageItem>}
      </PagePart>
    </PageLayout>
  )
}

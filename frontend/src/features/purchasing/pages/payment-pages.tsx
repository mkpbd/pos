import { useState } from 'react'
import { Link } from 'react-router'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { AlertTriangleIcon, BanIcon, Loader2Icon, PlusIcon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { FormField } from '@/components/common/form-field'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { PURCHASING_TABS } from '@/features/inventory/sections'
import { SupplierSelect } from '@/features/purchasing/components/supplier-select'
import { ListFilterBar, SupplierFilter } from '@/features/purchasing/components/list-filters'
import { useListFilters } from '@/features/purchasing/list-filters'
import { BillAllocations } from '@/features/purchasing/components/bill-allocations'
import {
  allocationProblems,
  hasProblems,
  toAllocationInput,
  useOpenBillsQuery,
  useSupplierAllocationsQuery,
  type AllocationValues,
} from '@/features/purchasing/bills'
import { Checkbox } from '@/components/ui/checkbox'
import {
  PAYMENT_METHODS,
  supplierMethodLabel,
  today,
  usePaymentsQuery,
  useRecordPaymentMutation,
  useRecordRefundMutation,
  useSupplierStatementQuery,
  useVoidSupplierMoneyMutation,
  type PaymentMethod,
  type SupplierPayment,
  type SupplierRefund,
  type VoidKind,
} from '@/features/purchasing/api'
import { useIdempotencyKey } from '@/features/returns/api'
import { errorMessage } from '@/i18n/api-errors'
import { enumLabel } from '@/i18n/labels'
import { useI18n } from '@/i18n/use-i18n'
import type { AdminMessageKey } from '@/i18n/types'
import { ApiError } from '@/lib/api/client'
import { rich } from '@/lib/i18n/rich'
import { handleFormError } from '@/lib/forms'
import { compareDecimal, MONEY_PATTERN } from '@/lib/money'
import { useSessionStore } from '@/stores/session-store'

/** "Other" is kept only on older payments; new entries use the payments ledger's methods (ST1). */
const METHODS = (Object.keys(PAYMENT_METHODS) as PaymentMethod[]).filter((m) => m !== 'other')
const schema = z.object({
  supplier_id: z.string().min(1, 'purchasing.validation.chooseSupplier'),
  amount: z.string().trim().regex(MONEY_PATTERN, 'purchasing.validation.amount').refine((v) => !/^0+(\.0+)?$/.test(v), 'purchasing.validation.positive'),
  method: z.enum(METHODS as [PaymentMethod, ...PaymentMethod[]]),
  reference: z.string().max(100),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'purchasing.validation.required'),
  notes: z.string().max(2000),
})
type Values = z.infer<typeof schema>
type MoneyKind = 'payment' | 'refund'

/** Errors about the cash drawer are shown in the dialog, next to what to do about them. */
const DRAWER_ERRORS = new Set(['CASH_SESSION_REQUIRED', 'INSUFFICIENT_CASH'])

const COPY: Record<MoneyKind, { title: AdminMessageKey; description: AdminMessageKey; date: AdminMessageKey; dateField: 'paid_on' | 'received_on'; submit: AdminMessageKey }> = {
  payment: {
    title: 'purchasing.money.paymentTitle',
    description: 'purchasing.money.paymentDescription',
    date: 'purchasing.money.paidOn',
    dateField: 'paid_on',
    submit: 'purchasing.money.recordPayment',
  },
  refund: {
    title: 'purchasing.money.refundTitle',
    description: 'purchasing.money.refundDescription',
    date: 'purchasing.money.receivedOn',
    dateField: 'received_on',
    submit: 'purchasing.money.recordRefund',
  },
}

/** Mounted inside DialogContent, so each opening starts empty (and with a fresh idempotency key). */
/** SC4a: bills chosen before the form opens ("Pay selected", "Pay this bill"): each at its amount; the payment is their sum. */
export type PaymentPrefill = { amount: string; values: AllocationValues }

function SupplierMoneyForm({ kind, supplierId, prefill, onDone }: { kind: MoneyKind; supplierId?: string; prefill?: PaymentPrefill; onDone: () => void }) {
  const payment = useRecordPaymentMutation()
  const refund = useRecordRefundMutation()
  const record = kind === 'payment' ? payment : refund
  const me = useAuth()
  const { t, money: formatMoney } = useI18n()
  const branchId = useSessionStore((s) => s.activeBranchId)
  const idempotency = useIdempotencyKey()
  const [drawerError, setDrawerError] = useState<ApiError | null>(null)
  const [allocations, setAllocations] = useState<AllocationValues>(prefill?.values ?? {})
  const [advanceOnly, setAdvanceOnly] = useState(false)
  const [allocationError, setAllocationError] = useState<string | null>(null)
  const copy = COPY[kind]
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { supplier_id: supplierId ?? '', amount: prefill?.amount ?? '', method: 'bank_transfer', reference: '', date: today(), notes: '' },
  })
  const { errors } = form.formState
  const [chosenSupplier, amount] = useWatch({ control: form.control, name: ['supplier_id', 'amount'] })
  // Bills and the advance matter only to payments (a refund consumes credit on the server).
  const billsSupplier = kind === 'payment' ? chosenSupplier : null
  const bills = useOpenBillsQuery(billsSupplier)
  const credit = useSupplierAllocationsQuery(billsSupplier)
  const problems = allocationProblems(amount, bills.data?.items ?? [], allocations)
  const advance = credit.data?.unallocated_total

  const onSubmit = form.handleSubmit((v) => {
    if (kind === 'payment' && hasProblems(problems)) return
    const base = { supplier_id: v.supplier_id, branch_id: branchId ?? null, amount: v.amount, method: v.method, reference: v.reference.trim() || null, notes: v.notes.trim() || null }
    const onError = (e: Error) => {
      idempotency.settle(e)
      if (e instanceof ApiError && DRAWER_ERRORS.has(e.code)) return setDrawerError(e)
      setDrawerError(null)
      const allocationMessage = e instanceof ApiError ? Object.entries(e.fieldErrors).find(([key]) => key.startsWith('allocations'))?.[1][0] : undefined
      setAllocationError(allocationMessage ?? null)
      handleFormError(e, form.setError, ['supplier_id', 'amount', 'method', 'reference', 'date', 'notes'])
      // The date is named after the document on the server.
      if (e instanceof ApiError && e.fieldErrors[copy.dateField]) form.setError('date', { type: 'server', message: e.fieldErrors[copy.dateField]?.[0] })
    }
    const onSuccess = (doc: SupplierPayment | SupplierRefund) => {
      idempotency.settle()
      toast.success(t(kind === 'payment' ? 'purchasing.money.paid' : 'purchasing.money.received', { number: doc.number, amount: formatMoney(doc.amount, doc.currency), supplier: doc.supplier?.name ?? '' }))
      onDone()
    }
    if (kind === 'payment') {
      // Bills chosen → exactly those (the rest is an advance); none → oldest first on the server, or all kept as an advance.
      const chosen = toAllocationInput(allocations)
      const allocation = chosen.length > 0 ? { auto_allocate: false, allocations: chosen } : advanceOnly ? { auto_allocate: false, allocations: [] } : {}
      const input = { ...base, paid_on: v.date, ...allocation }
      payment.mutate({ input, idempotencyKey: idempotency.keyFor(input) }, { onSuccess, onError })
    } else {
      const input = { ...base, received_on: v.date }
      refund.mutate({ input, idempotencyKey: idempotency.keyFor(input) }, { onSuccess, onError })
    }
  })

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t(copy.title)}</DialogTitle>
        <DialogDescription>{t(copy.description)}</DialogDescription>
      </DialogHeader>
      <form id={`supplier-${kind}-form`} onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        <FormField label={t('purchasing.money.supplier')} error={errors.supplier_id?.message} className="sm:col-span-2">
          <Controller
            control={form.control}
            name="supplier_id"
            render={({ field }) => (
              <SupplierSelect
                value={field.value || null}
                onChange={(id) => {
                  if (id !== field.value) setAllocations({})
                  field.onChange(id)
                }}
                invalid={!!errors.supplier_id}
              />
            )}
          />
        </FormField>
        <FormField label={t('purchasing.money.amountIn', { currency: me.organization?.base_currency ?? '' })} error={errors.amount?.message}><Input inputMode="decimal" {...form.register('amount')} /></FormField>
        <FormField label={t(copy.date)} error={errors.date?.message}><Input type="date" max={today()} {...form.register('date')} /></FormField>
        <FormField label={t('purchasing.money.method')} error={errors.method?.message}>
          <Controller control={form.control} name="method" render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger className="w-full" aria-label={t('purchasing.money.methodLabel')}><SelectValue /></SelectTrigger>
              <SelectContent>{METHODS.map((m) => <SelectItem key={m} value={m}>{supplierMethodLabel(m)}</SelectItem>)}</SelectContent>
            </Select>
          )} />
        </FormField>
        <FormField label={t('purchasing.money.reference')} error={errors.reference?.message}><Input placeholder={t('purchasing.money.referencePlaceholder')} {...form.register('reference')} /></FormField>
        {billsSupplier && (
          <div className="flex flex-col gap-2 sm:col-span-2">
            {advance && compareDecimal(advance, '0') > 0 && (
              <p className="rounded-md border bg-muted/40 p-2 text-sm">
                {rich(t('purchasing.money.advance'), { amount: <span className="font-mono">{formatMoney(advance, me.organization?.base_currency)}</span> })}{' '}
                <Link to={`/suppliers/${billsSupplier}?tab=bills`} className="underline" onClick={onDone}>{t('purchasing.money.applyAdvance')}</Link>
              </p>
            )}
            <BillAllocations
              bills={bills.data?.items}
              isPending={bills.isPending}
              error={bills.error}
              onRetry={() => bills.refetch()}
              values={allocations}
              onChange={(next) => {
                setAllocations(next)
                setAllocationError(null)
              }}
              total={amount}
              problems={problems}
              currency={me.organization?.base_currency}
              fillLabel={t('purchasing.money.payOldest')}
              remainderLabel={t('purchasing.money.remainder')}
              emptyHint={
                <div className="flex flex-col gap-2">
                  <span>{t('purchasing.money.emptyHint')}</span>
                  <Label className="font-normal">
                    <Checkbox checked={advanceOnly} onCheckedChange={(c) => setAdvanceOnly(c === true)} />
                    {t('purchasing.money.keepAdvance')}
                  </Label>
                </div>
              }
            />
            {allocationError && <p role="alert" className="text-sm text-destructive">{allocationError}</p>}
          </div>
        )}
        <FormField label={t('purchasing.money.notes')} error={errors.notes?.message} className="sm:col-span-2"><Textarea rows={2} {...form.register('notes')} /></FormField>
      </form>
      {drawerError && (
        <div role="alert" className="flex gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
          <span>
            {errorMessage(drawerError)}
            {drawerError.code === 'CASH_SESSION_REQUIRED' && rich(t('purchasing.money.openSession'), { registers: <Link to="/cash-registers" className="underline">{t('purchasing.money.cashRegisters')}</Link> })}
          </span>
        </div>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onDone} disabled={record.isPending}>{t('common.cancel')}</Button>
        <Button type="submit" form={`supplier-${kind}-form`} disabled={record.isPending}>
          {record.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {t(copy.submit)}
        </Button>
      </DialogFooter>
    </>
  )
}

function SupplierMoneyDialog({ kind, open, onOpenChange, supplierId, prefill }: { kind: MoneyKind; open: boolean; onOpenChange: (open: boolean) => void; supplierId?: string; prefill?: PaymentPrefill }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={kind === 'payment' ? 'max-h-[90vh] overflow-y-auto sm:max-w-2xl' : undefined}>
        {open && <SupplierMoneyForm kind={kind} supplierId={supplierId} prefill={prefill} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

export function RecordPaymentDialog(props: { open: boolean; onOpenChange: (open: boolean) => void; supplierId?: string; prefill?: PaymentPrefill }) {
  return <SupplierMoneyDialog kind="payment" {...props} />
}

export function RecordRefundDialog(props: { open: boolean; onOpenChange: (open: boolean) => void; supplierId?: string }) {
  return <SupplierMoneyDialog kind="refund" {...props} />
}

export type VoidTarget = { kind: VoidKind; doc: SupplierPayment | SupplierRefund }

/** Voids a supplier payment or refund: the entry stays (marked void) and the opposite money movement is booked. */
export function VoidSupplierMoneyDialog({ target, onOpenChange }: { target: VoidTarget | null; onOpenChange: (open: boolean) => void }) {
  const { t, money: formatMoney } = useI18n()
  const voidDoc = useVoidSupplierMoneyMutation()
  const [reason, setReason] = useState('')
  const doc = target?.doc
  const cash = doc?.method === 'cash'
  const drawer = t(target?.kind === 'payment' ? 'purchasing.void.drawerPayment' : 'purchasing.void.drawerRefund')

  return (
    <Dialog open={target !== null} onOpenChange={(o) => { if (!voidDoc.isPending) { setReason(''); onOpenChange(o) } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('purchasing.void.title', { number: doc?.number ?? '' })}</DialogTitle>
          <DialogDescription>
            {t('purchasing.void.description', { amount: doc ? formatMoney(doc.amount, doc.currency) : '', supplier: doc?.supplier?.name ?? t('purchasing.theSupplier') })}{cash && drawer}{t('purchasing.void.stays')}
          </DialogDescription>
        </DialogHeader>
        <form
          id="void-supplier-money-form"
          className="grid gap-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            if (!target || !reason.trim()) return
            voidDoc.mutate({ kind: target.kind, id: target.doc.id, reason: reason.trim() }, {
              onSuccess: (d) => {
                toast.success(t('purchasing.void.voided', { number: d.number }))
                setReason('')
                onOpenChange(false)
              },
              onError: (err) => toast.error(errorMessage(err)),
            })
          }}
        >
          <Label htmlFor="void-supplier-money-reason">{t('purchasing.void.reason')}</Label>
          <Input id="void-supplier-money-reason" autoFocus maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('purchasing.void.reasonPlaceholder')} />
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => { setReason(''); onOpenChange(false) }} disabled={voidDoc.isPending}>{t('purchasing.void.keep')}</Button>
          <Button type="submit" form="void-supplier-money-form" variant="destructive" disabled={!reason.trim() || voidDoc.isPending}>
            {voidDoc.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('purchasing.void.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** "Voided by …: reason" under a voided row. */
export function VoidNote({ doc }: { doc: SupplierPayment | SupplierRefund }) {
  const { t } = useI18n()
  if (!doc.voided_at) return null
  return <div className="text-xs text-destructive">{doc.voided_by?.name ? t('purchasing.void.noteBy', { name: doc.voided_by.name }) : t('purchasing.void.note')}{doc.void_reason ? `: ${doc.void_reason}` : ''}</div>
}

export function PaymentsPage() {
  const can = useCan()
  const { t, money: formatMoney } = useI18n()
  // UX-PU-03: search (number or reference) and supplier, in the URL.
  const filters = useListFilters(['supplier_id'] as const)
  const [recording, setRecording] = useState(false)
  const [voiding, setVoiding] = useState<VoidTarget | null>(null)
  const { data, error, isPending, refetch } = usePaymentsQuery({ page: filters.page, ...filters.query })
  const canPay = can('purchases.pay')

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('purchasing.title')}
        description={t('purchasing.payments.description')}
        actions={
          <>
            <ExportMenu list="supplierPayments" title={t('purchasing.export.supplierPayments')} query={filters.query} disabled={!data?.items.length} />
            {canPay && <Button onClick={() => setRecording(true)}><PlusIcon data-icon="inline-start" /> {t('purchasing.money.recordPayment')}</Button>}
          </>
        }
      />
      <SectionTabs tabs={PURCHASING_TABS} label={t('purchasing.sections')} />
      <ListFilterBar search={filters.values.q} onSearch={(q) => filters.set({ q })} searchLabel={t('purchasing.payments.search')} placeholder={t('purchasing.payments.searchPlaceholder')}>
        <SupplierFilter value={filters.values.supplier_id} onChange={(supplier_id) => filters.set({ supplier_id })} />
      </ListFilterBar>
      {isPending ? (
        <LoadingState rows={4} label={t('purchasing.payments.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        filters.filtered
          ? <EmptyState title={t('purchasing.filter.noMatch')} action={<Button variant="outline" onClick={filters.clear}>{t('purchasing.filter.clear')}</Button>} />
          : <EmptyState title={t('purchasing.payments.empty')} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('purchasing.col.number')}</TableHead>
                  <TableHead>{t('purchasing.col.supplier')}</TableHead>
                  <TableHead>{t('purchasing.col.paidOn')}</TableHead>
                  <TableHead className="hidden sm:table-cell">{t('purchasing.col.method')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('purchasing.col.reference')}</TableHead>
                  <TableHead className="text-right">{t('purchasing.col.amount')}</TableHead>
                  {canPay && <TableHead><span className="sr-only">{t('purchasing.col.actions')}</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((p) => (
                  <TableRow key={p.id} className={p.voided_at ? 'text-muted-foreground' : undefined}>
                    <TableCell className="font-mono text-sm">
                      {p.number}
                      {p.voided_at && <Badge variant="destructive" className="ml-2">{t('purchasing.void.badge')}</Badge>}
                    </TableCell>
                    <TableCell className="text-sm">{p.supplier?.name}<VoidNote doc={p} /></TableCell>
                    <TableCell className="text-sm">{p.paid_on}</TableCell>
                    <TableCell className="hidden sm:table-cell"><Badge variant="outline">{supplierMethodLabel(p.method)}</Badge></TableCell>
                    <TableCell className="hidden font-mono text-sm md:table-cell">{p.reference ?? '—'}</TableCell>
                    <TableCell className={p.voided_at ? 'text-right font-mono line-through' : 'text-right font-mono'}>{formatMoney(p.amount, p.currency)}</TableCell>
                    {canPay && (
                      <TableCell className="text-right">
                        {!p.voided_at && <Button variant="ghost" size="icon-sm" aria-label={t('purchasing.void.aria', { number: p.number })} onClick={() => setVoiding({ kind: 'payment', doc: p })}><BanIcon /></Button>}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <PaginationBar pagination={data.pagination} onPageChange={filters.setPage} />
        </>
      )}
      {canPay && <RecordPaymentDialog open={recording} onOpenChange={setRecording} />}
      {canPay && <VoidSupplierMoneyDialog target={voiding} onOpenChange={(o) => { if (!o) setVoiding(null) }} />}
    </div>
  )
}

const ENTRY_LABELS: Record<string, string> = {
  goods_receipt: 'Purchase',
  receipt_charge: 'Charge',
  landed_cost_voucher: 'Landed cost',
  purchase_return: 'Return',
  payment: 'Payment',
  refund: 'Refund received',
  payment_void: 'Payment voided',
  refund_void: 'Refund voided',
}

/** Running account of one supplier, opened from the Suppliers page. */
export function SupplierStatementSheet({ supplierId, onOpenChange }: { supplierId: string | null; onOpenChange: (open: boolean) => void }) {
  const can = useCan()
  const me = useAuth()
  const { t, money: formatMoney } = useI18n()
  const [paying, setPaying] = useState(false)
  const [refunding, setRefunding] = useState(false)
  const { data, error, isPending, refetch } = useSupplierStatementQuery(supplierId, {})
  const currency = me.organization?.base_currency

  return (
    <Sheet open={supplierId !== null} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>{data ? t('purchasing.statement.titleFor', { name: data.supplier.name }) : t('purchasing.statement.title')}</SheetTitle>
          <SheetDescription>{t('purchasing.statement.description')}</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-4 px-4 pb-4">
          {isPending ? (
            <LoadingState rows={4} label={t('purchasing.statement.loading')} />
          ) : error ? (
            <ErrorState error={error} onRetry={() => refetch()} />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
                <div>
                  <div className="text-xs text-muted-foreground">{t('purchasing.statement.balanceOwed')}</div>
                  <div className="font-mono text-xl font-semibold">{formatMoney(data.closing_balance, currency)}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {supplierId && <ExportMenu list="supplierStatement" title={t('purchasing.export.supplierStatement')} pathParams={{ id: supplierId }} size="sm" />}
                  {can('purchases.pay') && <Button size="sm" variant="outline" onClick={() => setRefunding(true)}>{t('purchasing.money.recordRefund')}</Button>}
                  {can('purchases.pay') && <Button size="sm" onClick={() => setPaying(true)}>{t('purchasing.money.recordPayment')}</Button>}
                </div>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('purchasing.col.date')}</TableHead>
                    <TableHead>{t('purchasing.statement.entry')}</TableHead>
                    <TableHead className="text-right">{t('purchasing.col.amount')}</TableHead>
                    <TableHead className="text-right">{t('purchasing.statement.balance')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell colSpan={3} className="text-sm text-muted-foreground">{t('purchasing.statement.opening')}</TableCell>
                    <TableCell className="text-right font-mono">{formatMoney(data.opening_balance)}</TableCell>
                  </TableRow>
                  {data.entries.map((e, i) => (
                    <TableRow key={`${e.type}-${e.id}-${i}`}>
                      <TableCell className="text-sm whitespace-nowrap">{e.date}</TableCell>
                      <TableCell className="text-sm">{enumLabel(t, 'purchasing.entry', e.type, ENTRY_LABELS[e.type] ?? e.type.replaceAll('_', ' '))} <span className="font-mono text-xs text-muted-foreground">{e.number}{e.reference && ` · ${e.reference}`}</span></TableCell>
                      <TableCell className={`text-right font-mono ${e.amount.startsWith('-') ? 'text-emerald-600 dark:text-emerald-400' : ''}`}>{formatMoney(e.amount)}</TableCell>
                      <TableCell className="text-right font-mono">{formatMoney(e.balance)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          )}
        </div>
        {supplierId && <RecordPaymentDialog open={paying} onOpenChange={setPaying} supplierId={supplierId} />}
        {supplierId && <RecordRefundDialog open={refunding} onOpenChange={setRefunding} supplierId={supplierId} />}
      </SheetContent>
    </Sheet>
  )
}

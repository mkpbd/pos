import { useEffect, useMemo, useRef, useState, type BaseSyntheticEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeftIcon, Loader2Icon, SendIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageTitle } from '@/components/common/page-head'
import { ErrorState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/features/auth/use-auth'
import { SupplierSelect } from '@/features/purchasing/components/supplier-select'
import { todayIn } from '@/features/promotions/report'
import { useIdempotencyKey } from '@/features/returns/api'
import {
  useDeleteVoucherMutation,
  usePostVoucherMutation,
  useSaveVoucherMutation,
  useVoucherPreviewQuery,
  type LandedCostVoucher,
  type VoucherInput,
} from '@/features/landed-cost/api'
import { sumMoney } from '@/features/landed-cost/allocation'
import { chargesSchema, emptyCharge, toChargeInput, type ChargeValue } from '@/features/landed-cost/charges'
import { ChargesEditor } from '@/features/landed-cost/components/charges-editor'
import { ReceiptPicker, type PickedReceipt } from '@/features/landed-cost/components/receipt-picker'
import { VoucherAllocationTable } from '@/features/landed-cost/components/voucher-allocation-table'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { rich } from '@/lib/i18n/rich'
import { handleFormError } from '@/lib/forms'
import { useSessionStore } from '@/stores/session-store'
import { trimDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'

const receiptShape = z.object({
  id: z.string(),
  number: z.string(),
  supplier_name: z.string().nullable(),
  store_name: z.string().nullable(),
  branch_id: z.string().nullable(),
  branch_name: z.string().nullable(),
  invoice_date: z.string().nullable(),
  total: z.string().nullable(),
  currency: z.string().nullable(),
})

const schema = z
  .object({
    voucher_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'landedCost.validation.required'),
    charge_supplier_id: z.string().min(1, 'landedCost.validation.supplier'),
    reference: z.string().max(64, 'landedCost.validation.max64'),
    notes: z.string().max(1000, 'landedCost.validation.max1000'),
    charges: chargesSchema,
    receipts: z.array(receiptShape),
  })
  .superRefine((v, ctx) => {
    if (v.charges.length === 0) ctx.addIssue({ code: 'custom', path: ['charges'], message: 'landedCost.validation.charges' })
    if (v.receipts.length === 0) ctx.addIssue({ code: 'custom', path: ['receipts'], message: 'landedCost.validation.receipts' })
  })

type Values = z.infer<typeof schema>

function defaults(voucher: LandedCostVoucher | undefined, timeZone: string | undefined): Values {
  if (!voucher) return { voucher_date: todayIn(timeZone), charge_supplier_id: '', reference: '', notes: '', charges: [emptyCharge()], receipts: [] }
  return {
    voucher_date: voucher.voucher_date,
    charge_supplier_id: voucher.charge_supplier?.id ?? '',
    reference: voucher.reference ?? '',
    notes: voucher.notes ?? '',
    charges: (voucher.charges ?? []).map((c): ChargeValue => ({
      type: c.type,
      description: c.description ?? '',
      amount: trimDecimal(c.amount),
      tax_amount: c.tax_amount && !/^0*(\.0*)?$/.test(c.tax_amount) ? trimDecimal(c.tax_amount) : '',
      allocation: c.allocation,
      charge_supplier_id: null,
    })),
    receipts: (voucher.receipts ?? []).map((r) => ({
      id: r.id,
      number: r.number,
      supplier_name: r.supplier?.name ?? null,
      store_name: r.store?.name ?? null,
      branch_id: r.store?.branch_id ?? null,
      branch_name: voucher.branch?.name ?? null,
      invoice_date: r.invoice_date ?? null,
      total: r.landed_total ?? r.subtotal ?? null,
      currency: voucher.currency,
    })),
  }
}

/** The voucher's branch is its receipts' branch (they must share one); else the current one. */
function toInput(values: Values, fallbackBranch: string | null): VoucherInput {
  return {
    branch_id: values.receipts.find((r) => r.branch_id)?.branch_id ?? fallbackBranch ?? '',
    voucher_date: values.voucher_date,
    charge_supplier_id: values.charge_supplier_id,
    reference: values.reference.trim() || null,
    notes: values.notes.trim() || null,
    charges: values.charges.map((c) => {
      const { charge_supplier_id: _ignored, ...rest } = toChargeInput(c)
      return rest
    }),
    receipt_ids: values.receipts.map((r) => r.id),
  }
}

/** Create or edit a draft landed cost voucher; "Save & post" posts it after a confirmation. */
export function VoucherForm({ voucher }: { voucher?: LandedCostVoucher }) {
  const navigate = useNavigate()
  const me = useAuth()
  const { t, money: formatMoney, message } = useI18n()
  const currency = voucher?.currency ?? me.organization?.base_currency
  const save = useSaveVoucherMutation()
  const post = usePostVoucherMutation()
  const remove = useDeleteVoucherMutation()
  const postKey = useIdempotencyKey()
  const [confirm, setConfirm] = useState<'post' | 'delete' | null>(null)
  const [pendingValues, setPendingValues] = useState<Values | null>(null)
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: defaults(voucher, me.organization?.timezone) })
  const { errors, isDirty } = form.formState
  // UX-PU-01: leaving with unsaved charges asks first; the form's own navigation after saving does not.
  const leavingRef = useRef(false)
  useEffect(() => {
    if (isDirty) leavingRef.current = false
  }, [isDirty])
  const leave = (go: () => void) => {
    leavingRef.current = true
    form.reset(form.getValues())
    go()
  }
  const activeBranchId = useSessionStore((s) => s.activeBranchId)
  const fallbackBranch = voucher?.branch?.id ?? activeBranchId

  // Server preview of the allocation, refreshed (debounced) while the draft is valid.
  const watched = useWatch({ control: form.control }) as Values
  const candidate = useMemo(() => {
    const parsed = schema.safeParse(watched)
    return parsed.success ? JSON.stringify(toInput(parsed.data, fallbackBranch)) : null
  }, [watched, fallbackBranch])
  const debounced = useDebouncedValue(candidate, 400)
  const previewInput = useMemo(() => (debounced ? (JSON.parse(debounced) as VoucherInput) : null), [debounced])
  const preview = useVoucherPreviewQuery(previewInput)

  const chargesTotal = sumMoney((watched.charges ?? []).map((c) => (/^\d+(\.\d{1,2})?$/.test(c?.amount?.trim() ?? '') ? c.amount.trim() : '0')))
  const taxTotal = sumMoney((watched.charges ?? []).map((c) => (/^\d+(\.\d{1,2})?$/.test(c?.tax_amount?.trim() ?? '') ? c.tax_amount.trim() : '0')))

  const fields = ['voucher_date', 'charge_supplier_id', 'reference', 'notes', 'charges', 'receipts'] as const

  const persist = (values: Values, andPost: boolean) => {
    const input = toInput(values, fallbackBranch)
    save.mutate({ id: voucher?.id, input }, {
      onSuccess: (saved) => {
        const done = () => leave(() => navigate(`/purchasing/landed-costs/${saved.id}`, { replace: true }))
        if (!andPost) {
          toast.success(t('landedCost.form.saved', { number: saved.number }))
          return done()
        }
        const payload = { id: saved.id }
        post.mutate({ ...payload, idempotencyKey: postKey.keyFor(payload) }, {
          onSuccess: (posted) => {
            postKey.settle()
            toast.success(t('landedCost.form.posted', { number: posted.number }))
            done()
          },
          onError: (e) => {
            postKey.settle(e)
            toast.error(errorMessage(e))
            done()
          },
          onSettled: () => setConfirm(null),
        })
      },
      onError: (error) => {
        setConfirm(null)
        // receipt_ids.* and branch_id errors belong to the receipts picker; the rest to their fields.
        const onReceipts = (key: string) => key.startsWith('receipt_ids') || key === 'branch_id'
        const receiptError = error instanceof ApiError ? Object.entries(error.fieldErrors).find(([key]) => onReceipts(key)) : undefined
        if (receiptError) form.setError('receipts', { type: 'server', message: receiptError[1][0] })
        const others = error instanceof ApiError && Object.keys(error.fieldErrors).some((key) => !onReceipts(key))
        if (!receiptError || others) handleFormError(error, form.setError, fields, { nested: true })
      },
    })
  }

  const askPost = (event?: BaseSyntheticEvent) => form.handleSubmit((values) => {
    setPendingValues(values)
    setConfirm('post')
  })(event)

  const busy = save.isPending || post.isPending
  const supplierError = errors.charge_supplier_id?.message
  const previewTotals = preview.data ? { onHand: preview.data.on_hand_total, sold: preview.data.consumed_total } : null

  return (
    <form onSubmit={(e) => void form.handleSubmit((v) => persist(v, false))(e)} noValidate className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <UnsavedGuard when={isDirty} leavingRef={leavingRef} />
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label={t('landedCost.back')}><Link to="/purchasing/landed-costs"><ArrowLeftIcon /></Link></Button>
        <h1 className="font-heading text-2xl font-semibold tracking-tight"><PageTitle>{voucher ? t('landedCost.form.edit', { number: voucher.number }) : t('landedCost.form.new')}</PageTitle></h1>
        {voucher && <Badge variant="outline">{t('landedCost.status.draft')}</Badge>}
        {voucher && (
          <Button type="button" variant="ghost" className="ml-auto" onClick={() => setConfirm('delete')}>
            <Trash2Icon data-icon="inline-start" /> {t('landedCost.form.deleteDraft')}
          </Button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{t('landedCost.form.intro')}</p>
      <Card>
        <CardHeader><CardTitle>{t('landedCost.form.bill')}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('landedCost.field.billedBy')} error={supplierError} hint={t('landedCost.form.billedByHint')}>
            <Controller control={form.control} name="charge_supplier_id" render={({ field }) => <SupplierSelect value={field.value || null} onChange={field.onChange} invalid={!!supplierError} />} />
          </FormField>
          <FormField label={t('landedCost.field.voucherDate')} error={errors.voucher_date?.message}><Input type="date" {...form.register('voucher_date')} /></FormField>
          <FormField label={t('landedCost.field.supplierBillNo')} error={errors.reference?.message}><Input maxLength={64} {...form.register('reference')} /></FormField>
          <FormField label={t('landedCost.field.notes')} error={errors.notes?.message}><Textarea rows={1} {...form.register('notes')} /></FormField>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t('landedCost.charges.title')}</CardTitle>
          <CardDescription>{t('landedCost.form.chargesDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <ChargesEditor control={form.control} register={form.register} errors={errors} />
          <p className="text-sm">
            {rich(t('landedCost.form.summary'), {
              charges: <span className="font-mono">{formatMoney(chargesTotal, currency)}</span>,
              tax: <span className="font-mono">{formatMoney(taxTotal)}</span>,
              payable: <span className="font-mono font-semibold" data-testid="voucher-payable">{formatMoney(sumMoney([chargesTotal, taxTotal]), currency)}</span>,
            })}
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t('landedCost.receipts.title')}</CardTitle>
          <CardDescription>{t('landedCost.form.receiptsDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <Controller control={form.control} name="receipts" render={({ field }) => <ReceiptPicker selected={field.value as PickedReceipt[]} onChange={(v) => { field.onChange(v); form.clearErrors('receipts') }} invalid={!!errors.receipts} />} />
          {errors.receipts?.message && <p role="alert" className="text-sm text-destructive">{message(errors.receipts.message)}</p>}
        </CardContent>
      </Card>
      <section aria-labelledby="voucher-preview-heading" className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <h2 id="voucher-preview-heading" className="text-lg font-semibold">{t('landedCost.allocation.preview')}</h2>
          {preview.isFetching && <Loader2Icon className="size-4 animate-spin text-muted-foreground" aria-label={t('landedCost.form.updatingPreview')} />}
        </div>
        {!candidate ? (
          <p className="text-sm text-muted-foreground">{t('landedCost.form.incomplete')}</p>
        ) : preview.error ? (
          <ErrorState error={preview.error} onRetry={() => preview.refetch()} />
        ) : preview.data ? (
          <VoucherAllocationTable lines={preview.data.allocations} currency={currency} label={t('landedCost.allocation.preview')} />
        ) : (
          <p className="text-sm text-muted-foreground">{t('landedCost.form.calculating')}</p>
        )}
      </section>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="submit" variant="outline" disabled={busy}>
          {save.isPending && !post.isPending && confirm === null && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {t('landedCost.form.saveDraft')}
        </Button>
        <Button type="button" disabled={busy} onClick={askPost}><SendIcon data-icon="inline-start" /> {t('landedCost.form.savePost')}</Button>
      </div>
      <ConfirmDialog
        open={confirm === 'post'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t('landedCost.form.postTitle')}
        description={
          <>
            {previewTotals
              ? rich(t('landedCost.form.postSplit'), {
                  onHand: <span className="font-mono">{formatMoney(previewTotals.onHand, currency)}</span>,
                  sold: <span className="font-mono">{formatMoney(previewTotals.sold, currency)}</span>,
                })
              : t('landedCost.form.postGeneric')}
            {rich(t('landedCost.form.postOwed'), { amount: <span className="font-mono">{formatMoney(sumMoney([chargesTotal, taxTotal]), currency)}</span> })}
          </>
        }
        confirmLabel={t('landedCost.form.postConfirm')}
        destructive={false}
        pending={busy}
        onConfirm={() => pendingValues && persist(pendingValues, true)}
      />
      {voucher && (
        <ConfirmDialog
          open={confirm === 'delete'}
          onOpenChange={(open) => !open && setConfirm(null)}
          title={t('landedCost.form.deleteTitle', { number: voucher.number })}
          description={t('landedCost.form.deleteDescription')}
          confirmLabel={t('landedCost.form.deleteDraft')}
          pending={remove.isPending}
          onConfirm={() =>
            remove.mutate(voucher.id, {
              onSuccess: () => { toast.success(t('landedCost.form.deleted', { number: voucher.number })); leave(() => navigate('/purchasing/landed-costs', { replace: true })) },
              onError: (e) => toast.error(errorMessage(e)),
              onSettled: () => setConfirm(null),
            })
          }
        />
      )}
    </form>
  )
}

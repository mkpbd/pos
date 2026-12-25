import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeftIcon, Loader2Icon, PlusIcon, SendIcon, Trash2Icon, UserMinusIcon, XCircleIcon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { CardHead } from '@/components/common/card-head'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageTitle } from '@/components/common/page-head'
import { PageFields, PageForm, PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { StoreSelect } from '@/components/common/store-select'
import { VariantPicker } from '@/components/common/variant-picker'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useIdempotencyKey } from '@/features/returns/api'
import { canRemoveInvite, useRemoveRfqSupplierMutation, useRfqActionMutation, useSaveRfqMutation, type Rfq, type RfqSupplier } from '@/features/procurement/api'
import { EmailBadge, SupplierChecklist } from '@/features/procurement/components/supplier-pickers'
import { handleFormError } from '@/lib/forms'
import { errorMessage } from '@/i18n/api-errors'
import { translate, useI18n } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'
import { trimDecimal } from '@/lib/money'

const QUANTITY = /^\d{1,15}(\.\d{1,3})?$/

const variantShape = z.object({
  id: z.string(),
  label: z.string(),
  sku: z.string(),
  unit_code: z.string().nullable(),
  allow_decimal: z.boolean(),
  track_stock: z.boolean(),
  track_batches: z.boolean(),
  purchase_price: z.string().optional(),
  tax_rate: z.string().nullable(),
})

const schema = z.object({
  title: z.string().trim().min(1, 'procurement.form.titleRequired').max(150, 'procurement.form.max150'),
  store_id: z.string().min(1, 'procurement.form.deliveryStoreRequired'),
  needed_by: z.string(),
  reply_by: z.string(),
  notes: z.string().max(2000, 'procurement.form.max2000'),
  suppliers: z.array(z.object({ id: z.string(), name: z.string(), code: z.string().optional(), email: z.string().nullable().optional() })),
  lines: z
    .array(z.object({ variant: variantShape.nullable(), quantity: z.string(), requisition_line_id: z.string().nullable() }))
    .min(1, 'procurement.form.linesRequired')
    .superRefine((lines, ctx) => {
      const seen = new Set<string>()
      lines.forEach((line, i) => {
        const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [i, path], message })
        const q = line.quantity.trim()
        // Messages are dictionary keys (translated where shown); the unit one is translated here.
        if (!line.variant) issue('variant', 'procurement.form.chooseProduct')
        else if (seen.has(line.variant.id)) issue('variant', 'procurement.form.duplicateRfq')
        if (line.variant) seen.add(line.variant.id)
        if (!QUANTITY.test(q) || /^0+(\.0+)?$/.test(q)) issue('quantity', 'procurement.form.quantityInvalid')
        else if (line.variant && !line.variant.allow_decimal && q.includes('.') && !/\.0+$/.test(q)) issue('quantity', translate('procurement.form.wholeOnly', { unit: line.variant.unit_code ?? translate('procurement.units') }))
      })
    }),
})

type Values = z.infer<typeof schema>

const emptyLine = (): Values['lines'][number] => ({ variant: null, quantity: '', requisition_line_id: null })

function defaults(rfq?: Rfq): Values {
  if (!rfq) return { title: '', store_id: '', needed_by: '', reply_by: '', notes: '', suppliers: [], lines: [emptyLine()] }
  return {
    title: rfq.title,
    store_id: rfq.store?.id ?? '',
    needed_by: rfq.needed_by ?? '',
    reply_by: rfq.reply_by ?? '',
    notes: rfq.notes ?? '',
    suppliers: (rfq.suppliers ?? []).map((s) => ({ id: s.supplier.id, name: s.supplier.name, code: s.supplier.code, email: s.supplier.email ?? null })),
    lines: (rfq.lines ?? []).map((l) => ({
      variant: l.variant && {
        id: l.variant.id,
        label: l.variant.variant_name ? `${l.variant.product_name} — ${l.variant.variant_name}` : l.variant.product_name,
        sku: l.variant.sku,
        unit_code: l.variant.unit_code ?? l.variant.unit ?? null,
        allow_decimal: l.variant.allow_decimal ?? false,
        track_stock: true,
        track_batches: false,
        tax_rate: null,
      },
      quantity: trimDecimal(l.quantity),
      requisition_line_id: l.requisition_line_id,
    })),
  }
}

function lineError(errors: unknown, index: number, field: string): string | undefined {
  return (errors as Record<number, Record<string, { message?: string }>> | undefined)?.[index]?.[field]?.message
}

/** Create or edit a draft RFQ: lines, suppliers to invite; "Save & send" sends it. */
export function RfqForm({ rfq }: { rfq?: Rfq }) {
  const navigate = useNavigate()
  const { t, message } = useI18n()
  const save = useSaveRfqMutation()
  const action = useRfqActionMutation()
  const sendKey = useIdempotencyKey()
  const cancelKey = useIdempotencyKey()
  const [confirm, setConfirm] = useState<'send' | 'cancel' | null>(null)
  const [pendingValues, setPendingValues] = useState<Values | null>(null)
  const removeSupplier = useRemoveRfqSupplierMutation()
  const [removing, setRemoving] = useState<RfqSupplier | null>(null)
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: defaults(rfq) })
  const { errors } = form.formState
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'lines' })
  const lines = useWatch({ control: form.control, name: 'lines' })
  const suppliers = useWatch({ control: form.control, name: 'suppliers' })
  const fromRequisition = !!rfq?.requisition

  const persist = (values: Values, andSend: boolean) => {
    const input = {
      title: values.title.trim(),
      store_id: values.store_id,
      needed_by: values.needed_by || null,
      reply_by: values.reply_by || null,
      notes: values.notes.trim() || null,
      supplier_ids: values.suppliers.map((s) => s.id),
      // Lines of an RFQ raised from a requisition are fixed (they hold its quantities).
      ...(fromRequisition ? {} : { lines: values.lines.map((l) => ({ variant_id: l.variant?.id ?? '', quantity: l.quantity.trim() })) }),
    }
    save.mutate({ id: rfq?.id, input }, {
      onSuccess: (saved) => {
        const done = () => navigate(`/purchasing/rfqs/${saved.id}`, { replace: true })
        if (!andSend) {
          toast.success(t('procurement.toast.savedDraft', { number: saved.number }))
          return done()
        }
        const payload = { id: saved.id, action: 'send' as const }
        action.mutate({ ...payload, idempotencyKey: sendKey.keyFor(payload) }, {
          onSuccess: (sent) => {
            sendKey.settle()
            const emailed = (sent.suppliers ?? []).filter((s) => s.emailed_at).length
            toast.success(emailed ? t('procurement.rfqForm.sentEmailed', { number: sent.number, count: emailed }) : t('procurement.rfqForm.sent', { number: sent.number }))
            done()
          },
          onError: (e) => {
            sendKey.settle(e)
            toast.error(errorMessage(e))
            done()
          },
          onSettled: () => setConfirm(null),
        })
      },
      onError: (error) => {
        setConfirm(null)
        handleFormError(error, form.setError, ['title', 'store_id', 'needed_by', 'reply_by', 'notes', 'suppliers', 'lines'], { nested: true })
      },
    })
  }

  const askSend = form.handleSubmit((values) => {
    let blocked = false
    if (!values.reply_by) {
      form.setError('reply_by', { type: 'manual', message: 'procurement.rfqForm.replyByRequired' })
      blocked = true
    }
    if (values.suppliers.length < 2) {
      form.setError('suppliers', { type: 'manual', message: 'procurement.rfqForm.suppliersRequired' })
      blocked = true
    }
    if (blocked) return
    setPendingValues(values)
    setConfirm('send')
  })

  // Q1 §7: a supplier already saved on the draft can be taken off at once (unticking waits for Save).
  const invited = (rfq?.suppliers ?? []).filter((invite) => canRemoveInvite(rfq ?? { status: 'draft' }, invite, true))
  const removeInvite = (invite: RfqSupplier) => {
    if (!rfq) return
    removeSupplier.mutate({ rfqId: rfq.id, supplierId: invite.supplier.id }, {
      onSuccess: () => {
        form.setValue('suppliers', form.getValues('suppliers').filter((s) => s.id !== invite.supplier.id))
        toast.success(t('procurement.toast.supplierRemoved', { name: invite.supplier.name, number: rfq.number }))
      },
      onError: (e) => toast.error(errorMessage(e)),
      onSettled: () => setRemoving(null),
    })
  }

  const busy = save.isPending || action.isPending

  return (
    <PageForm errors={errors} onSubmit={form.handleSubmit((v) => persist(v, false))} noValidate className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PagePart id="header">
        <PageItems className="flex flex-wrap items-center gap-2">
          <PageItem id="back">
            <Button asChild variant="ghost" size="icon" aria-label={t('procurement.rfqs.back')}><Link to="/purchasing/rfqs"><ArrowLeftIcon /></Link></Button>
          </PageItem>
          <h1 className="font-heading text-2xl font-semibold tracking-tight"><PageTitle>{rfq ? t('procurement.form.editTitle', { number: rfq.number }) : t('procurement.rfqForm.newTitle')}</PageTitle></h1>
          {rfq && <PageItem id="status"><Badge variant="outline">{t('procurement.rfqStatus.draft')}</Badge></PageItem>}
          {rfq && (
            <PageItem id="cancel">
              {(words) => (
                <Button type="button" variant="ghost" className="ml-auto" onClick={() => setConfirm('cancel')}>
                  <XCircleIcon data-icon="inline-start" /> {words(t('procurement.rfqs.cancel'))}
                </Button>
              )}
            </PageItem>
          )}
        </PageItems>
      </PagePart>
      {rfq?.requisition && (
        <PagePart id="source">
          <p className="text-sm text-muted-foreground">
            {rich(t('procurement.rfqForm.fromRequisition'), { number: <Link to={`/purchasing/requisitions/${rfq.requisition.id}`} className="font-mono text-foreground underline-offset-4 hover:underline">{rfq.requisition.number}</Link> })}
          </p>
        </PagePart>
      )}
      <PagePart id="request">
        <Card>
          <CardHead title={t('procurement.form.request')} />
          <PageFields as={CardContent} className="grid gap-4 sm:grid-cols-2">
            <FormField name="title" label={t('procurement.field.title')} error={errors.title?.message} className="sm:col-span-2"><Input maxLength={150} {...form.register('title')} /></FormField>
            <FormField name="store_id" label={t('procurement.rfqForm.deliverTo')} error={errors.store_id?.message}>
              {(label) => <Controller control={form.control} name="store_id" render={({ field }) => <StoreSelect value={field.value || null} onChange={field.onChange} invalid={!!errors.store_id} aria-label={label} />} />}
            </FormField>
            <FormField name="needed_by" label={t('procurement.field.neededBy')} error={errors.needed_by?.message}><Input type="date" {...form.register('needed_by')} /></FormField>
            <FormField name="reply_by" label={t('procurement.field.replyBy')} error={errors.reply_by?.message} hint={t('procurement.rfqForm.replyByHint')}><Input type="date" {...form.register('reply_by')} /></FormField>
            <FormField name="notes" label={t('procurement.rfqForm.notesForSuppliers')} error={errors.notes?.message} className="sm:col-span-2"><Textarea rows={2} {...form.register('notes')} /></FormField>
          </PageFields>
        </Card>
      </PagePart>
      <PagePart id="items">
        <Card>
          <CardHead title={t('procurement.form.items')} description={t('procurement.rfqForm.itemsDescription')} />
          <CardContent className="flex flex-col gap-3">
            <ul className="flex flex-col gap-2" aria-label={t('procurement.rfqForm.linesAria')}>
              {fields.map((field, i) => {
                const line = lines?.[i]
                const err = (f: string) => lineError(errors.lines, i, f)
                const fixed = fromRequisition
                return (
                  <li key={field.id} className="grid gap-2 sm:grid-cols-[1fr_8rem_2.5rem] sm:items-start">
                    <div>
                      {fixed ? (
                        <div className="py-1.5">
                          <div className="font-medium">{line?.variant?.label}</div>
                          <div className="font-mono text-xs text-muted-foreground">{line?.variant?.sku}</div>
                        </div>
                      ) : (
                        <Controller control={form.control} name={`lines.${i}.variant`} render={({ field: f }) => <VariantPicker value={f.value} onChange={f.onChange} invalid={!!err('variant')} aria-label={t('procurement.form.productAria', { n: String(i + 1) })} />} />
                      )}
                      {err('variant') && <p className="mt-1 text-xs text-destructive">{message(err('variant') ?? '')}</p>}
                    </div>
                    <div>
                      <Input aria-label={t('procurement.form.quantityAria', { n: String(i + 1) })} inputMode="decimal" placeholder={t('procurement.col.qty')} readOnly={fixed} aria-invalid={!!err('quantity') || undefined} {...form.register(`lines.${i}.quantity`)} />
                      {err('quantity') && <p className="mt-1 text-xs text-destructive">{message(err('quantity') ?? '')}</p>}
                    </div>
                    {!fixed && <Button type="button" variant="ghost" size="icon-sm" aria-label={t('procurement.form.removeLine', { n: String(i + 1) })} disabled={fields.length === 1} onClick={() => remove(i)}><Trash2Icon /></Button>}
                  </li>
                )
              })}
            </ul>
            {typeof (errors.lines as { message?: string } | undefined)?.message === 'string' && <p className="text-sm text-destructive">{message((errors.lines as { message: string }).message)}</p>}
            {fromRequisition ? (
              <PageItem id="lines_note">{(words) => <p className="text-xs text-muted-foreground">{words(t('procurement.rfqForm.linesFixed'))}</p>}</PageItem>
            ) : (
              <PageItem id="add_line">{(words) => <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => append(emptyLine())}><PlusIcon data-icon="inline-start" /> {words(t('procurement.form.addLine'))}</Button>}</PageItem>
            )}
          </CardContent>
        </Card>
      </PagePart>
      <PagePart id="suppliers">
        <Card>
          <CardHead title={t('procurement.rfqs.suppliers')} description={t('procurement.rfqForm.suppliersDescription')} />
          <CardContent className="flex flex-col gap-4">
            {invited.length > 0 && (
              <PageItem id="on_rfq_now">
                {(words, help) => (
                  <div className="flex flex-col gap-1">
                    <p className="text-sm font-medium">{words(t('procurement.rfqForm.onRfqNow'))}</p>
                    <ul className="flex flex-col divide-y rounded-md border" aria-label={t('procurement.rfqForm.onRfqAria')}>
                      {invited.map((invite) => (
                        <li key={invite.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-sm">
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="font-medium">{invite.supplier.name}</span>
                            <EmailBadge email={invite.supplier.email} />
                          </span>
                          <PageItem id="remove">
                            <Button type="button" variant="ghost" size="sm" aria-label={t('procurement.rfqs.removeAria', { name: invite.supplier.name })} onClick={() => setRemoving(invite)}>
                              <UserMinusIcon data-icon="inline-start" /> {t('common.remove')}
                            </Button>
                          </PageItem>
                        </li>
                      ))}
                    </ul>
                    <p className="text-xs text-muted-foreground">{help(t('procurement.rfqForm.removeHint'))}</p>
                  </div>
                )}
              </PageItem>
            )}
            <PageItem id="suppliers">
              <Controller control={form.control} name="suppliers" render={({ field }) => <SupplierChecklist selected={field.value} onChange={(v) => { field.onChange(v); form.clearErrors('suppliers') }} />} />
              {errors.suppliers?.message && <p role="alert" className="mt-2 text-sm text-destructive">{message(errors.suppliers.message)}</p>}
            </PageItem>
          </CardContent>
        </Card>
      </PagePart>
      <PagePart id="actions">
        <PageItems className="flex flex-wrap justify-end gap-2">
          <PageItem id="save_draft">
            {(words) => (
              <Button type="submit" variant="outline" disabled={busy}>
                {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {words(t('procurement.form.saveDraft'))}
              </Button>
            )}
          </PageItem>
          <PageItem id="save_send">{(words) => <Button type="button" disabled={busy} onClick={askSend}><SendIcon data-icon="inline-start" /> {words(t('procurement.rfqForm.saveSend'))}</Button>}</PageItem>
        </PageItems>
      </PagePart>
      <ConfirmDialog
        open={confirm === 'send'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t('procurement.rfqForm.sendTitle')}
        description={t('procurement.rfqForm.sendDescription', { emailed: String((suppliers ?? []).filter((s) => s.email).length), total: String((suppliers ?? []).length) })}
        confirmLabel={t('procurement.rfqForm.sendConfirm')}
        destructive={false}
        pending={busy}
        onConfirm={() => pendingValues && persist(pendingValues, true)}
      />
      {rfq && (
        <ConfirmDialog
          open={removing !== null}
          onOpenChange={(open) => !open && setRemoving(null)}
          title={t('procurement.confirm.removeSupplierTitle', { name: removing?.supplier.name ?? t('procurement.supplierFallback'), number: rfq.number })}
          description={t('procurement.confirm.removeSupplierDraft')}
          confirmLabel={t('procurement.confirm.removeSupplier')}
          pending={removeSupplier.isPending}
          onConfirm={() => removing && removeInvite(removing)}
        />
      )}
      {rfq && (
        <ConfirmDialog
          open={confirm === 'cancel'}
          onOpenChange={(open) => !open && setConfirm(null)}
          title={t('procurement.confirm.cancelTitle', { number: rfq.number })}
          description={t('procurement.rfqForm.cancelDescription')}
          confirmLabel={t('procurement.rfqs.cancel')}
          pending={action.isPending}
          onConfirm={() => {
            const payload = { id: rfq.id, action: 'cancel' as const }
            action.mutate({ ...payload, idempotencyKey: cancelKey.keyFor(payload) }, {
              onSuccess: () => { cancelKey.settle(); toast.success(t('procurement.toast.cancelled', { number: rfq.number })); navigate('/purchasing/rfqs') },
              onError: (e) => { cancelKey.settle(e); toast.error(errorMessage(e)) },
              onSettled: () => setConfirm(null),
            })
          }}
        />
      )}
    </PageForm>
  )
}

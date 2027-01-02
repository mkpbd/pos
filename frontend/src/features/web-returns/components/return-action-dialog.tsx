import { useState, type FormEvent } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField, RequiredStar } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { isRetryable, useIdempotencyKey } from '@/features/returns/api'
import {
  useWebReturnActionMutation,
  WEB_REFUND_METHODS,
  type WebRefundMethod,
  type WebReturn,
  type WebReturnAction,
  type WebReturnActionInput,
} from '@/features/web-returns/api'
import {
  approvableQuantity,
  approveBody,
  isStaleReturnError,
  lineName,
  quantityError,
  refundMethodName,
  returnErrorMessage,
  shippingCap,
  shippingRefundError,
  trimQuantity,
} from '@/features/web-returns/returns'
import { useI18n, type I18n } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { fieldErrorMap } from '@/lib/forms'
import { rich } from '@/lib/i18n/rich'
import { isZeroDecimal } from '@/lib/money'

type Copy = { title: string; description: string; submit: string; success: string }

function copyFor({ t, money }: I18n, action: WebReturnAction, ret: WebReturn): Copy {
  const number = ret.number
  switch (action) {
    case 'approve':
      return {
        title: t('webReturns.do.approve.title', { number }),
        description: t('webReturns.do.approve.description'),
        submit: t('webReturns.do.approve.submit'),
        success: t('webReturns.do.approve.success', { number }),
      }
    case 'reject':
      return {
        title: t('webReturns.do.reject.title', { number }),
        description: t('webReturns.do.reject.description'),
        submit: t('webReturns.do.reject.submit'),
        success: t('webReturns.do.reject.success', { number }),
      }
    case 'receive':
      return {
        title: t('webReturns.do.receive.title', { number }),
        description: t('webReturns.do.receive.description'),
        submit: t('webReturns.do.receive.submit'),
        success: t('webReturns.do.receive.success', { number }),
      }
    case 'refund':
      return {
        title: t('webReturns.do.refund.title', { number }),
        description: ret.on_account
          ? t('webReturns.do.refund.onAccount', { credited: money(ret.on_account.credited, ret.currency) })
          : t('webReturns.do.refund.description', { amount: money(ret.refund_amount, ret.currency) }),
        submit: t('webReturns.action.refund'),
        success: t('webReturns.do.refund.success', { number }),
      }
  }
}

/** Render with `key={action}` so each opening starts fresh. */
type Props = { ret: WebReturn; action: WebReturnAction; onClose: () => void }

/** One dialog per staff step; each submit carries an Idempotency-Key reused on a safe retry. */
export function ReturnActionDialog({ ret, action, onClose }: Props) {
  const i18n = useI18n()
  const { t, money } = i18n
  const mutation = useWebReturnActionMutation()
  const idempotency = useIdempotencyKey()
  const copy = copyFor(i18n, action, ret)
  const [quantities, setQuantities] = useState<Record<string, string>>(() => Object.fromEntries(ret.lines.map((l) => [l.order_line_id, approvableQuantity(l)])))
  const [shippingRefund, setShippingRefund] = useState('')
  const [note, setNote] = useState('')
  const [reason, setReason] = useState('')
  const [restock, setRestock] = useState<Record<string, boolean>>(() => Object.fromEntries(ret.lines.map((l) => [l.order_line_id, l.restock ?? true])))
  const [method, setMethod] = useState<WebRefundMethod | ''>('')
  const [reference, setReference] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const cap = shippingCap(ret)
  // CT3: what comes off the customer's dues is not paid out, so it has no payment method.
  const payout = ret.on_account ? ret.on_account.payout : ret.refund_amount
  const paysOut = !ret.on_account || !isZeroDecimal(payout)

  const qtyErrors = Object.fromEntries(ret.lines.map((l) => [l.order_line_id, quantityError(quantities[l.order_line_id] ?? '', approvableQuantity(l))]))
  const allZero = ret.lines.every((l) => /^0+$/.test((quantities[l.order_line_id] ?? '').trim()))
  const shippingError = shippingRefundError(shippingRefund, cap)
  const invalid =
    action === 'approve' ? Object.values(qtyErrors).some(Boolean) || allZero || !!shippingError
    : action === 'reject' ? !reason.trim()
    : action === 'refund' ? paysOut && !method
    : false

  const buildInput = (): WebReturnActionInput => {
    const base = { id: ret.id, idempotencyKey: '' }
    switch (action) {
      case 'approve':
        return { ...base, action, body: approveBody(ret, quantities, shippingRefund, note) }
      case 'reject':
        return { ...base, action, body: { reason: reason.trim() } }
      case 'receive':
        return { ...base, action, body: { lines: ret.lines.map((l) => ({ order_line_id: l.order_line_id, restock: restock[l.order_line_id] ?? true })) } }
      case 'refund':
        if (!paysOut) return { ...base, action, body: {} }
        return { ...base, action, body: reference.trim() ? { method: method as WebRefundMethod, reference: reference.trim() } : { method: method as WebRefundMethod } }
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (invalid || mutation.isPending) return
    const input = buildInput()
    input.idempotencyKey = idempotency.keyFor({ id: ret.id, action, body: input.body })
    setErrors({})
    mutation.mutate(input, {
      onSuccess: () => {
        idempotency.settle()
        toast.success(copy.success)
        onClose()
      },
      onError: (error) => {
        idempotency.settle(error)
        if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
          setErrors(fieldErrorMap(error))
          return
        }
        toast.error(returnErrorMessage(error))
        if (isStaleReturnError(error)) onClose()
        else if (isRetryable(error)) toast.message(t('webOrders.retrySafely'))
      },
    })
  }

  const destructive = action === 'reject'
  const lineErrors = Object.entries(errors).filter(([k]) => k.startsWith('lines'))

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !mutation.isPending) onClose() }}>
      {/* UX-WO-03: a stray click outside keeps what was typed; Back, × and Esc still close. */}
      <DialogContent className="sm:max-w-xl" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        {(action === 'reject' || action === 'refund') && <p className="-mb-2 text-sm text-muted-foreground">{t('common.requiredNote')}</p>}
        <form id="return-action-form" noValidate onSubmit={submit} className="flex flex-col gap-4">
          {action === 'approve' && (
            <>
              <div className="overflow-x-auto rounded-md border">
                <Table aria-label={t('webReturns.do.approve.quantities')}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('webOrders.col.item')}</TableHead>
                      <TableHead className="w-28 text-right">{t('webReturns.do.approve.accept')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {ret.lines.map((l) => {
                      const id = `approve-qty-${l.order_line_id}`
                      const err = qtyErrors[l.order_line_id]
                      return (
                        <TableRow key={l.order_line_id}>
                          <TableCell className="text-sm">
                            <Label htmlFor={id} className="font-medium">{lineName(l)}</Label>
                            <div className="text-xs text-muted-foreground">{t('webReturns.do.approve.requested', { quantity: approvableQuantity(l) })}</div>
                            {err && <p id={`${id}-error`} className="text-xs text-destructive">{err}</p>}
                          </TableCell>
                          <TableCell className="text-right">
                            <Input
                              id={id}
                              type="number"
                              inputMode="numeric"
                              min={0}
                              max={approvableQuantity(l)}
                              step={1}
                              className="ml-auto w-20 text-right"
                              value={quantities[l.order_line_id] ?? ''}
                              aria-invalid={err ? true : undefined}
                              aria-describedby={err ? `${id}-error` : undefined}
                              onChange={(e) => setQuantities((q) => ({ ...q, [l.order_line_id]: e.target.value }))}
                            />
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
              {allZero && <p role="alert" className="text-sm text-destructive">{t('webReturns.do.approve.allZero')}</p>}
              <FormField
                label={t('webReturns.do.approve.shipping')}
                error={shippingError ?? errors.shipping_refund}
                hint={cap ? t('webReturns.do.approve.shippingHintCap', { amount: money(cap, ret.currency) }) : t('webReturns.do.approve.shippingHint')}
              >
                <Input inputMode="decimal" className="w-40" value={shippingRefund} onChange={(e) => setShippingRefund(e.target.value)} placeholder="0.00" />
              </FormField>
              <FormField label={t('webOrders.form.noteOptional')} error={errors.note} hint={t('webReturns.do.approve.noteHint')}>
                <Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              </FormField>
            </>
          )}
          {action === 'reject' && (
            <FormField label={t('webOrders.form.reason')} error={errors.reason} hint={t('webReturns.do.reject.reasonHint')} required>
              <Textarea autoFocus rows={3} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('webReturns.do.reject.placeholder')} />
            </FormField>
          )}
          {action === 'receive' && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{t('webReturns.do.receive.legend')}</legend>
              {ret.lines.map((l) => {
                const id = `restock-${l.order_line_id}`
                return (
                  <div key={l.order_line_id} className="flex items-start gap-2 rounded-md border p-2">
                    <Checkbox id={id} checked={restock[l.order_line_id] ?? true} onCheckedChange={(v) => setRestock((r) => ({ ...r, [l.order_line_id]: v === true }))} />
                    <Label htmlFor={id} className="flex flex-col items-start gap-0.5 font-normal">
                      <span className="font-medium">{t('webReturns.do.receive.restock', { name: lineName(l) })}</span>
                      <span className="text-xs text-muted-foreground">{t(trimQuantity(l.quantity) === '1' ? 'webReturns.do.receive.unit' : 'webReturns.do.receive.units', { quantity: trimQuantity(l.quantity) })}</span>
                    </Label>
                  </div>
                )
              })}
            </fieldset>
          )}
          {action === 'refund' && ret.on_account && !isZeroDecimal(ret.on_account.credited) && (
            <p className="text-sm">
              {rich(t('webReturns.do.refund.credited'), { amount: <span className="font-mono font-semibold" data-testid="refund-credited">{money(ret.on_account.credited, ret.currency)}</span> })}
            </p>
          )}
          {action === 'refund' && paysOut && (
            <>
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-0.5"><Label htmlFor="refund-method">{t('webOrders.form.paidBackBy')}</Label><RequiredStar /></div>
                <Select value={method} onValueChange={(v) => setMethod(v as WebRefundMethod)}>
                  <SelectTrigger id="refund-method" className="w-full" aria-required aria-invalid={errors.method ? true : undefined}>
                    <SelectValue placeholder={t('webOrders.form.chooseMethod')} />
                  </SelectTrigger>
                  <SelectContent>
                    {WEB_REFUND_METHODS.map((m) => <SelectItem key={m} value={m}>{refundMethodName(m)}</SelectItem>)}
                  </SelectContent>
                </Select>
                {errors.method && <p className="text-sm text-destructive">{errors.method}</p>}
              </div>
              <FormField label={t('webOrders.do.referenceOptional')} error={errors.reference} hint={t('webOrders.form.transactionHint')}>
                <Input maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} />
              </FormField>
              <p className="text-sm">
                {rich(t('webReturns.do.refund.amount'), { amount: <span className="font-mono font-semibold" data-testid="refund-due">{money(payout, ret.currency)}</span> })}
              </p>
            </>
          )}
          {lineErrors.length > 0 && <p role="alert" className="text-sm text-destructive">{lineErrors[0]?.[1]}</p>}
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>{t('common.back')}</Button>
          <Button type="submit" form="return-action-form" variant={destructive ? 'destructive' : 'default'} disabled={mutation.isPending || invalid}>
            {mutation.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {copy.submit}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

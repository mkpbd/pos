import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { AlertTriangleIcon, Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { StoreSelect } from '@/components/common/store-select'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useBranchesQuery } from '@/features/branches/api'
import { isRetryable, useIdempotencyKey } from '@/features/returns/api'
import {
  STORE_CREDIT_METHODS,
  useStoreCreditChangeMutation,
  type StoreCreditAction,
  type StoreCreditMethod,
} from '@/features/customers/store-credit-api'
import { errorMessage } from '@/i18n/api-errors'
import { methodLabel } from '@/i18n/labels'
import { useI18n } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { rich } from '@/lib/i18n/rich'
import { fieldErrorMap } from '@/lib/forms'
import { addDecimal, compareDecimal, isZeroDecimal, MONEY_PATTERN } from '@/lib/money'
import { useSessionStore } from '@/stores/session-store'

const METHODS = Object.keys(STORE_CREDIT_METHODS) as StoreCreditMethod[]
/** The server's ceiling for one advance / pay-out. */
const MAX_AMOUNT = '10000000'
const SIGNED_MONEY = /^-?\d{1,16}(\.\d{1,2})?$/

type Props = {
  action: StoreCreditAction | null
  onOpenChange: (open: boolean) => void
  customer: { id: string; name: string }
  /** The current balance (null while loading); the server still checks it. */
  balance: string | null
  currency?: string
}

/** The first active store of the branch chosen in the header, as a starting point. */
function useDefaultStoreId(): string | null {
  const branchId = useSessionStore((s) => s.activeBranchId)
  const branches = useBranchesQuery({ page: 1, per_page: 100, is_active: true })
  const branch = branches.data?.items.find((b) => b.id === branchId)
  return branch?.stores.find((s) => s.is_active)?.id ?? null
}

/** Mounted inside DialogContent, so each opening starts with an empty form. */
function StoreCreditForm({ action, onOpenChange, customer, balance, currency, change }: Omit<Props, 'action'> & { action: StoreCreditAction; change: ReturnType<typeof useStoreCreditChangeMutation> }) {
  const { t, money } = useI18n()
  const defaultStoreId = useDefaultStoreId()
  const submitLabel = t(`customers.credit.submit.${action}`)
  const [storeId, setStoreId] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<StoreCreditMethod>('cash')
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [blocker, setBlocker] = useState<{ code: string; message: string } | null>(null)
  const idempotency = useIdempotencyKey()
  const movesMoney = action !== 'adjustment'
  const store = storeId ?? defaultStoreId
  // UX-CL-01: an adjustment shows the balance it leads to before it is posted (a missing minus adds).
  const typed = amount.trim()
  const after = !movesMoney && balance !== null && SIGNED_MONEY.test(typed) && !isZeroDecimal(typed) ? addDecimal(balance, typed, 2) : null

  const validate = (): Record<string, string> => {
    const next: Record<string, string> = {}
    const value = amount.trim()
    if (movesMoney) {
      if (!store) next.store_id = t('customers.credit.chooseStore')
      if (!MONEY_PATTERN.test(value) || isZeroDecimal(value)) next.amount = t('customers.credit.amountInvalid')
      else if (compareDecimal(value, MAX_AMOUNT) > 0) next.amount = t('customers.credit.atMost', { amount: money(MAX_AMOUNT, currency) })
      else if (action === 'withdrawal' && balance !== null && compareDecimal(value, balance) > 0) next.amount = t('customers.credit.atMostBalance', { amount: money(balance, currency) })
    } else {
      if (!SIGNED_MONEY.test(value) || isZeroDecimal(value)) next.amount = t('customers.credit.signedInvalid')
      else if (value.startsWith('-') && balance !== null && compareDecimal(value.slice(1), balance) > 0) next.amount = t('customers.credit.belowZero', { amount: money(balance, currency) })
      if (!note.trim()) next.reason = t('customers.credit.sayWhy')
    }
    return next
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const local = validate()
    setErrors(local)
    if (Object.keys(local).length > 0) return
    setBlocker(null)
    const input = movesMoney
      ? { store_id: store as string, amount: amount.trim(), method, ...(reference.trim() ? { reference: reference.trim() } : {}), ...(note.trim() ? { note: note.trim() } : {}) }
      : { amount: amount.trim(), reason: note.trim() }
    change.mutate({ customerId: customer.id, action, input, idempotencyKey: idempotency.keyFor({ action, input }) }, {
      onSuccess: (r) => {
        idempotency.settle()
        const number = r.receipt_number ?? r.entry.receipt_number
        toast.success(`${number ? `${number}: ` : ''}${t(`customers.credit.done.${action}`, { amount: money(r.entry.amount.replace(/^-/, ''), currency), name: customer.name, balance: money(r.balance, currency) })}`)
        onOpenChange(false)
      },
      onError: (error) => {
        idempotency.settle(error)
        if (error instanceof ApiError && error.code === 'INSUFFICIENT_STORE_CREDIT') {
          const left = typeof error.details.balance === 'string' ? error.details.balance : null
          setErrors({ amount: left ? t('customers.credit.onlyBalance', { amount: money(left, currency) }) : errorMessage(error) })
          return
        }
        if (error instanceof ApiError && (error.code === 'CASH_SESSION_REQUIRED' || error.code === 'INSUFFICIENT_CASH')) {
          setBlocker({ code: error.code, message: errorMessage(error) })
          return
        }
        setErrors(fieldErrorMap(error))
        if (isRetryable(error)) toast.message(t('customers.credit.retry', { action: submitLabel }))
      },
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t(`customers.credit.dialog.${action}`)}</DialogTitle>
        <DialogDescription>
          {customer.name}
          {balance !== null && rich(t('customers.credit.balanceOf'), { amount: <span className="font-mono">{money(balance, currency)}</span> })}
        </DialogDescription>
      </DialogHeader>
      <form id="store-credit-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        {movesMoney ? (
          <>
            {/* Remounted once the default store is known, so the Select never switches from uncontrolled to controlled. */}
            <FormField label={t('customers.credit.store')} error={errors.store_id} className="sm:col-span-2">
              <StoreSelect key={store ? 'chosen' : 'none'} value={store} onChange={(id) => { setStoreId(id); setBlocker(null) }} aria-label={t('customers.credit.store')} invalid={!!errors.store_id} />
            </FormField>
            <FormField label={currency ? t('customers.credit.amountIn', { currency }) : t('customers.credit.amount')} error={errors.amount}>
              <Input inputMode="decimal" className="font-mono" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} />
            </FormField>
            <FormField label={t('customers.credit.method')} error={errors.method}>
              <Select value={method} onValueChange={(v) => { setMethod(v as StoreCreditMethod); setBlocker(null) }}>
                <SelectTrigger className="w-full" aria-label={t('customers.credit.method')}><SelectValue /></SelectTrigger>
                <SelectContent>{METHODS.map((m) => <SelectItem key={m} value={m}>{methodLabel(t, m)}</SelectItem>)}</SelectContent>
              </Select>
            </FormField>
            {method === 'cash' && (
              <p className="text-sm text-muted-foreground sm:col-span-2">
                {action === 'top_up' ? t('customers.credit.cashIn') : t('customers.credit.cashOut')}
              </p>
            )}
            {method !== 'cash' && (
              <FormField label={t('customers.credit.reference')} error={errors.reference} className="sm:col-span-2">
                <Input maxLength={100} placeholder={t('customers.credit.referencePlaceholder')} value={reference} onChange={(e) => setReference(e.target.value)} />
              </FormField>
            )}
            <FormField label={t('customers.credit.note')} error={errors.note} className="sm:col-span-2">
              <Input maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
            </FormField>
          </>
        ) : (
          <>
            <FormField
              label={currency ? t('customers.credit.signedAmountIn', { currency }) : t('customers.credit.signedAmount')}
              error={errors.amount}
              hint={after === null || balance === null ? t('customers.credit.negativeHint') : (
                <span className={after.startsWith('-') ? 'text-destructive' : typed.startsWith('-') ? 'text-amber-700 dark:text-amber-400' : undefined} data-testid="credit-after">
                  {t('customers.balanceAfter', { from: money(balance, currency), to: money(after, currency) })}
                </span>
              )}
            >
              <Input inputMode="decimal" className="font-mono" autoFocus placeholder={t('customers.credit.signedPlaceholder')} value={amount} onChange={(e) => setAmount(e.target.value)} />
            </FormField>
            <FormField label={t('customers.credit.reason')} error={errors.reason}>
              <Input maxLength={200} placeholder={t('customers.credit.reasonPlaceholder')} value={note} onChange={(e) => setNote(e.target.value)} />
            </FormField>
          </>
        )}
        {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-2">{errors.form}</p>}
      </form>

      {blocker && (
        <div role="alert" className="flex gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
          <div className="flex flex-col gap-1">
            <span>{blocker.message}</span>
            {blocker.code === 'CASH_SESSION_REQUIRED' && (
              <span className="text-muted-foreground">
                {rich(t('customers.credit.openSession'), {
                  pos: <Link to="/pos" className="underline">{t('customers.payment.posTerminal')}</Link>,
                  registers: <Link to="/cash-registers" className="underline">{t('customers.payment.cashRegisters')}</Link>,
                })}
              </span>
            )}
          </div>
        </div>
      )}

      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={change.isPending}>{t('common.cancel')}</Button>
        <Button type="submit" form="store-credit-form" disabled={change.isPending}>
          {change.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {submitLabel}
        </Button>
      </DialogFooter>
    </>
  )
}

/** Add an advance (money in), pay store credit out (money out) or adjust it (no money). */
export function StoreCreditDialog({ action, onOpenChange, ...props }: Props) {
  const change = useStoreCreditChangeMutation()
  return (
    <Dialog open={action !== null} onOpenChange={(o) => { if (!change.isPending) onOpenChange(o) }}>
      <DialogContent>
        {action && <StoreCreditForm action={action} onOpenChange={onOpenChange} change={change} {...props} />}
      </DialogContent>
    </Dialog>
  )
}

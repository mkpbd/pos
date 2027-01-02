import { useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link } from 'react-router'
import { AlertTriangleIcon, Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/features/auth/use-auth'
import { useReceiveCustomerPaymentMutation, type CustomerPayment } from '@/features/customers/api'
import { MoneyReceiptContent } from '@/features/customers/components/money-receipt'
import { isRetryable, useIdempotencyKey } from '@/features/returns/api'
import { useCustomerBalancesQuery } from '@/features/sales/api'
import { ApiError } from '@/lib/api/client'
import { handleFormError } from '@/lib/forms'
import { errorMessage } from '@/i18n/api-errors'
import { methodLabel, walletLabel } from '@/i18n/labels'
import { useI18n } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'
import { compareDecimal, MONEY_PATTERN } from '@/lib/money'
import { MOBILE_WALLETS, MONEY_METHODS, type MobileWallet, type MoneyMethod } from '@/lib/payment-methods'
import { useSessionStore } from '@/stores/session-store'

const METHODS = Object.keys(MONEY_METHODS) as MoneyMethod[]
const WALLETS = Object.keys(MOBILE_WALLETS) as MobileWallet[]
const FIELDS = ['amount', 'method', 'wallet', 'reference', 'notes'] as const

const schema = z.object({
  amount: z.string().trim().regex(MONEY_PATTERN, 'customers.validation.amount').refine((v) => !/^0+(\.0+)?$/.test(v), 'customers.validation.positive'),
  method: z.enum(METHODS as [MoneyMethod, ...MoneyMethod[]]),
  // WAL1: the wallet of a mobile banking payment ('' = not chosen).
  wallet: z.string(),
  reference: z.string().max(100),
  notes: z.string().max(1000),
}).refine((v) => v.method !== 'mobile_banking' || v.wallet !== '', { path: ['wallet'], message: 'customers.validation.wallet' })
type Values = z.infer<typeof schema>

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  customer: { id: string; code: string; name: string } | null
  /** CT2: where the keyboard goes when it closes (the till: its search field), else back to the button. */
  returnFocus?: () => void
}

/** Mounted inside DialogContent, so each opening starts with an empty form. */
function ReceivePaymentForm({ onOpenChange, customer, receive }: Omit<Props, 'open' | 'returnFocus'> & { receive: ReturnType<typeof useReceiveCustomerPaymentMutation> }) {
  const me = useAuth()
  const { t, money } = useI18n()
  const currency = me.organization?.base_currency
  const branchId = useSessionStore((s) => s.activeBranchId)
  const branch = me.branches.find((b) => b.id === branchId)
  const balances = useCustomerBalancesQuery(customer ? [customer.id] : [], !!customer)
  const balance = customer ? balances.data?.[customer.id] : undefined
  const owes = balance !== undefined && compareDecimal(balance.replace(/^-/, ''), '0') > 0 && !balance.startsWith('-')
  // CT2: the payment just taken: its money receipt takes the form's place.
  const [taken, setTaken] = useState<CustomerPayment | null>(null)
  const [blocker, setBlocker] = useState<{ code: string; message: string } | null>(null)
  // One Idempotency-Key per logical payment, reused when the same payload is retried.
  const idempotency = useIdempotencyKey()

  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { amount: '', method: 'cash', wallet: '', reference: '', notes: '' } })
  const { errors } = form.formState
  const method = useWatch({ control: form.control, name: 'method' })

  const onSubmit = form.handleSubmit((v) => {
    if (!customer || !branchId) return
    if (balance !== undefined && compareDecimal(v.amount, balance.startsWith('-') ? '0' : balance) > 0) {
      form.setError('amount', { type: 'max', message: t('customers.payment.atMost', { amount: money(balance, currency) }) })
      return
    }
    setBlocker(null)
    const input = { customer_id: customer.id, branch_id: branchId, amount: v.amount.trim(), method: v.method, ...(v.method === 'mobile_banking' ? { wallet: v.wallet as MobileWallet } : {}), reference: v.reference.trim() || null, notes: v.notes.trim() || null }
    receive.mutate({ input, idempotencyKey: idempotency.keyFor(input) }, {
      onSuccess: (p) => {
        idempotency.settle()
        toast.success(t('customers.payment.received', { number: p.number, amount: money(p.amount, p.currency), name: customer.name }))
        if (p.receipt) setTaken(p)
        else onOpenChange(false)
      },
      onError: (error) => {
        idempotency.settle(error)
        if (error instanceof ApiError && error.code === 'PAYMENT_EXCEEDS_BALANCE') {
          const outstanding = typeof error.details.outstanding === 'string' ? error.details.outstanding : null
          form.setError('amount', { type: 'server', message: outstanding ? t('customers.payment.atMost', { amount: money(outstanding, currency) }) : errorMessage(error) })
          void balances.refetch()
          return
        }
        if (error instanceof ApiError && (error.code === 'CASH_SESSION_REQUIRED' || error.code === 'INSUFFICIENT_CASH')) {
          setBlocker({ code: error.code, message: errorMessage(error) })
          return
        }
        handleFormError(error, form.setError, FIELDS)
        if (isRetryable(error)) toast.message(t('customers.payment.retry'))
      },
    })
  })

  if (taken) return <MoneyReceiptContent payment={taken} fresh onClose={() => onOpenChange(false)} />

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('customers.payment.title')}</DialogTitle>
        <DialogDescription>
          {customer ? <>{customer.name} <span className="font-mono text-xs">{customer.code}</span></> : t('customers.payment.customerPayment')}
          {branch && t('customers.payment.into', { branch: branch.name })}
        </DialogDescription>
      </DialogHeader>

      <div className="flex items-center justify-between rounded-md border p-3">
        <span className="text-sm text-muted-foreground">{t('customers.payment.balance')}</span>
        <span className="font-mono text-lg font-semibold" data-testid="balance-owed">
          {balances.isPending ? '…' : balance !== undefined ? money(balance, currency) : '—'}
        </span>
      </div>
      {balances.error && <p className="text-sm text-muted-foreground">{t('customers.payment.balanceError')}</p>}
      {balance !== undefined && !owes && <p className="text-sm text-muted-foreground">{t('customers.payment.owesNothing', { name: customer?.name ?? '' })}</p>}
      {!branchId && <p role="alert" className="text-sm text-destructive">{t('customers.payment.chooseBranch')}</p>}

      <form id="receive-payment-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        <FormField label={t('customers.payment.amount', { currency: currency ?? '' })} error={errors.amount?.message}>
          <Input inputMode="decimal" className="font-mono" autoFocus {...form.register('amount')} />
        </FormField>
        <FormField label={t('customers.payment.method')} error={errors.method?.message}>
          <Controller control={form.control} name="method" render={({ field }) => (
            <Select value={field.value} onValueChange={(v) => { field.onChange(v); setBlocker(null) }}>
              <SelectTrigger className="w-full" aria-label={t('customers.payment.methodLabel')}><SelectValue /></SelectTrigger>
              <SelectContent>{METHODS.map((m) => <SelectItem key={m} value={m}>{methodLabel(t, m)}</SelectItem>)}</SelectContent>
            </Select>
          )} />
        </FormField>
        {owes && (
          <Button type="button" variant="link" size="sm" className="-mt-2 justify-self-start px-0 sm:col-span-2" onClick={() => form.setValue('amount', balance, { shouldValidate: true })}>
            {t('customers.payment.payFull', { amount: money(balance, currency) })}
          </Button>
        )}
        {method === 'mobile_banking' && (
          <FormField label={t('common.wallet.label')} error={errors.wallet?.message}>
            <Controller control={form.control} name="wallet" render={({ field }) => (
              <Select value={field.value || undefined} onValueChange={field.onChange}>
                <SelectTrigger className="w-full" aria-label={t('common.wallet.label')} aria-invalid={errors.wallet ? true : undefined}><SelectValue placeholder={t('common.wallet.choose')} /></SelectTrigger>
                <SelectContent>{WALLETS.map((w) => <SelectItem key={w} value={w}>{walletLabel(t, w)}</SelectItem>)}</SelectContent>
              </Select>
            )} />
          </FormField>
        )}
        {method === 'cash' && (
          <p className="text-sm text-muted-foreground sm:col-span-2">{branch ? t('customers.payment.cashIntoBranch', { branch: branch.name }) : t('customers.payment.cashInto')}</p>
        )}
        <FormField label={t('customers.payment.reference')} error={errors.reference?.message} className="sm:col-span-2">
          <Input placeholder={t('customers.payment.referencePlaceholder')} {...form.register('reference')} />
        </FormField>
        <FormField label={t('customers.payment.notes')} error={errors.notes?.message} className="sm:col-span-2">
          <Textarea rows={2} {...form.register('notes')} />
        </FormField>
      </form>

      {blocker && (
        <div role="alert" className="flex gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
          <div className="flex flex-col gap-1">
            <span>{blocker.message}</span>
            {blocker.code === 'CASH_SESSION_REQUIRED' && (
              <span className="text-muted-foreground">
                {rich(t('customers.payment.openSession'), {
                  pos: <Link to="/pos" className="underline">{t('customers.payment.posTerminal')}</Link>,
                  registers: <Link to="/cash-registers" className="underline">{t('customers.payment.cashRegisters')}</Link>,
                })}
              </span>
            )}
          </div>
        </div>
      )}

      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={receive.isPending}>{t('common.cancel')}</Button>
        <Button type="submit" form="receive-payment-form" disabled={receive.isPending || !branchId || !customer || (balance !== undefined && !owes)}>
          {receive.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {t('customers.payment.submit')}
        </Button>
      </DialogFooter>
    </>
  )
}

/**
 * Records money a customer pays against what they owe (accounts receivable). Paid into the
 * active branch; cash goes into the cashier's open register session there. CT2: then shows the
 * money receipt to print.
 */
export function ReceivePaymentDialog({ open, onOpenChange, customer, returnFocus }: Props) {
  const receive = useReceiveCustomerPaymentMutation()
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!receive.isPending) onOpenChange(o) }}>
      <DialogContent className="max-h-[92svh] overflow-y-auto" onCloseAutoFocus={returnFocus && ((e) => { e.preventDefault(); returnFocus() })}>
        <ReceivePaymentForm onOpenChange={onOpenChange} customer={customer} receive={receive} />
      </DialogContent>
    </Dialog>
  )
}

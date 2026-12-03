import { useState, type FormEvent } from 'react'
import { Loader2Icon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useIssueVoucherMutation, type IssuedGiftCard, type VoucherInput } from '@/features/gift-cards/api'
import { isRetryable, useIdempotencyKey } from '@/features/returns/api'
import { CustomerSearch } from '@/features/web-orders/components/customer-search'
import { fieldErrorMap } from '@/lib/forms'
import { useI18n } from '@/i18n/use-i18n'
import { compareDecimal, isZeroDecimal, MONEY_PATTERN } from '@/lib/money'

/** Same bounds as a sold gift card. */
const MIN_AMOUNT = '10'
const MAX_AMOUNT = '1000000'

/** YYYY-MM-DD a year from today (local date). */
function inTwelveMonths(): string {
  const d = new Date()
  d.setFullYear(d.getFullYear() + 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

type Props = { open: boolean; onOpenChange: (open: boolean) => void; onIssued: (issued: IssuedGiftCard) => void }

/** Mounted inside DialogContent, so each opening starts with an empty form. */
function VoucherForm({ onOpenChange, onIssued, issue }: Omit<Props, 'open'> & { issue: ReturnType<typeof useIssueVoucherMutation> }) {
  const me = useAuth()
  const can = useCan()
  const { t, money } = useI18n()
  const currency = me.organization?.base_currency
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(null)
  const [expiresAt, setExpiresAt] = useState(inTwelveMonths)
  const [neverExpires, setNeverExpires] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const idempotency = useIdempotencyKey()

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const value = amount.trim()
    const local: Record<string, string> = {}
    if (!MONEY_PATTERN.test(value) || isZeroDecimal(value)) local.amount = t('giftCards.voucher.amountInvalid')
    else if (compareDecimal(value, MIN_AMOUNT) < 0 || compareDecimal(value, MAX_AMOUNT) > 0) local.amount = t('giftCards.voucher.between', { min: money(MIN_AMOUNT, currency), max: money(MAX_AMOUNT, currency) })
    if (!reason.trim()) local.reason = t('giftCards.voucher.sayWhy')
    if (!neverExpires && !expiresAt) local.expires_at = t('giftCards.voucher.chooseExpiry')
    setErrors(local)
    if (Object.keys(local).length > 0) return

    const input: VoucherInput = {
      amount: value,
      reason: reason.trim(),
      ...(customer ? { customer_id: customer.id } : {}),
      ...(neverExpires ? { expires_at: null, never_expires: true } : { expires_at: expiresAt }),
    }
    issue.mutate({ input, idempotencyKey: idempotency.keyFor(input) }, {
      onSuccess: (issued) => {
        idempotency.settle()
        onOpenChange(false)
        onIssued(issued)
      },
      onError: (error) => {
        idempotency.settle(error)
        setErrors(fieldErrorMap(error))
        if (isRetryable(error)) toast.message(t('giftCards.voucher.retry'))
      },
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('giftCards.voucher.title')}</DialogTitle>
        <DialogDescription>{t('giftCards.voucher.description')}</DialogDescription>
      </DialogHeader>
      <form id="voucher-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        <FormField label={currency ? t('giftCards.voucher.amountIn', { currency }) : t('giftCards.voucher.amount')} error={errors.amount}>
          <Input inputMode="decimal" className="font-mono" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} />
        </FormField>
        <FormField label={t('giftCards.voucher.validUntil')} error={errors.expires_at}>
          <Input type="date" value={neverExpires ? '' : expiresAt} disabled={neverExpires} onChange={(e) => setExpiresAt(e.target.value)} />
        </FormField>
        <div className="flex items-center gap-2 sm:col-span-2">
          <Checkbox id="voucher-never-expires" checked={neverExpires} onCheckedChange={(v) => setNeverExpires(v === true)} />
          <Label htmlFor="voucher-never-expires" className="font-normal">{t('giftCards.voucher.noExpiry')}</Label>
        </div>
        <FormField label={t('giftCards.voucher.reason')} error={errors.reason} className="sm:col-span-2">
          <Input maxLength={200} placeholder={t('giftCards.voucher.reasonPlaceholder')} value={reason} onChange={(e) => setReason(e.target.value)} />
        </FormField>
        {can('customers.view') && (
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="text-sm font-medium">{t('giftCards.voucher.customer')}</span>
            {customer ? (
              <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                <span data-testid="voucher-customer">{customer.name}</span>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t('giftCards.voucher.removeCustomer')} onClick={() => setCustomer(null)}><XIcon /></Button>
              </div>
            ) : (
              <CustomerSearch onSelect={(c) => setCustomer({ id: c.id, name: c.name })} />
            )}
            {errors.customer_id && <p className="text-sm text-destructive">{errors.customer_id}</p>}
          </div>
        )}
        {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-2">{errors.form}</p>}
      </form>
      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={issue.isPending}>{t('common.cancel')}</Button>
        <Button type="submit" form="voucher-form" disabled={issue.isPending}>
          {issue.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {t('giftCards.voucher.submit')}
        </Button>
      </DialogFooter>
    </>
  )
}

/** gift_cards.manage: a voucher with no money taken; the full code is handed to `onIssued` (shown once). */
export function IssueVoucherDialog({ open, onOpenChange, onIssued }: Props) {
  const issue = useIssueVoucherMutation()
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!issue.isPending) onOpenChange(o) }}>
      <DialogContent>
        {open && <VoucherForm onOpenChange={onOpenChange} onIssued={onIssued} issue={issue} />}
      </DialogContent>
    </Dialog>
  )
}

import { InfoIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useLocale } from '../i18n/locale'
import { formatDate } from '../i18n/format'
import { formatPrice } from '../money'
import type { CheckoutPreview, CodAdvance, ManualPaymentOption } from '../types'
import { accountTypeLabel, methodNames } from './manual-methods'

/*
 * BD1c: what the checkout and the landing-page order form say next to the payment choices — the
 * shop's number for a Send Money method, and the advance a cash-on-delivery order needs.
 */

/** "Send the money to 01XXXXXXXXX (Personal) after placing the order." */
export function ManualMethodNote({ method, className }: { method: Partial<Pick<ManualPaymentOption, 'account_number' | 'account_type'>>; className?: string }) {
  const { t } = useLocale()
  return (
    <span className={cn('block text-sm', className)} data-testid="manual-method-note">
      {method.account_number ? t('payments.checkout.sendAfter', { number: method.account_number, type: accountTypeLabel(t, method.account_type) }) : t('payments.checkout.payAfter')}
    </span>
  )
}

/** "Pay the delivery charge of ৳120 in advance by bKash / Nagad after placing your order. The rest is paid in cash on delivery." */
export function CodAdvanceNotice({ advance, currency, className }: { advance: CodAdvance; currency: string | null; className?: string }) {
  const { t } = useLocale()
  const methods = methodNames(Array.isArray(advance.methods) ? advance.methods : [])
  return (
    <span role="note" className={cn('mt-1 flex items-start gap-2 rounded-md bg-sf-canvas px-3 py-2 text-sm font-medium text-sf-heading', className)} data-testid="cod-advance-notice">
      <InfoIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{t('payments.codAdvance.notice', { amount: formatPrice(advance.amount, currency), methods: methods || 'bKash / Nagad / Rocket' })}</span>
    </span>
  )
}

/** CT3: what is left of the shopper's credit and when this order must be paid — or why it cannot go on account. */
export function CreditNote({ credit, currency }: { credit: NonNullable<CheckoutPreview['credit']>; currency: string | null }) {
  const { t } = useLocale()
  if (credit.problem === 'overdue') {
    return (
      <span className="block text-sm font-medium text-sf-sale" data-testid="credit-problem">
        {t('checkout.payment.creditOverdue', { amount: formatPrice(credit.overdue, currency), date: formatDate(credit.pay_by) })}
      </span>
    )
  }
  return (
    <>
      <span className={cn('block text-sm', credit.problem === 'limit' && 'font-medium text-sf-sale')} data-testid={credit.problem === 'limit' ? 'credit-problem' : 'credit-left'}>
        {t(credit.problem === 'limit' ? 'checkout.payment.creditLimit' : 'checkout.payment.creditLeft', { available: formatPrice(credit.available, currency), limit: formatPrice(credit.credit_limit, currency) })}
      </span>
      {credit.problem === null && <span className="block text-sm">{credit.credit_days > 0 ? t('checkout.payment.creditDays', { count: credit.credit_days }) : t('checkout.payment.creditSameDay')}</span>}
    </>
  )
}

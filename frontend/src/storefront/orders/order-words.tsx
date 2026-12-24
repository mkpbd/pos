import { useLocale } from '../i18n/locale'
import { rich } from '../i18n/rich'
import type { OrderView } from '../types'

/** The shopper's first name, as the thank-you heading greets them ('' = none given). */
export const firstNameOf = (order: Pick<OrderView, 'contact'>): string => order.contact.name.trim().split(/\s+/)[0] ?? ''

/** "Your order number is … We have sent a confirmation to …" — the second half only when the shopper gave an e-mail address. */
export function OrderConfirmation({ order }: { order: Pick<OrderView, 'number' | 'contact'> }) {
  const { t } = useLocale()
  const number = (
    <strong className="text-sf-heading" data-testid="order-number">
      {order.number}
    </strong>
  )
  const { email } = order.contact
  return <>{email ? rich(t('orders.page.confirmation'), { number, email }) : rich(t('orders.page.confirmationNumber'), { number })}</>
}

import { useState } from 'react'
import { HandCoinsIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useCan } from '@/features/auth/use-auth'
import { ReceivePaymentDialog } from '@/features/customers/components/receive-payment-dialog'
import type { CustomerRef } from '@/features/pos/cart-store'
import { useCustomerBalancesQuery } from '@/features/sales/api'
import { useI18n } from '@/i18n/use-i18n'
import { compareDecimal } from '@/lib/money'

/**
 * CT2: what the chosen customer owes, with "Collect due", also before anything is in the cart.
 * `priced` is the amount the priced cart already shows in its own line (no second text then).
 */
export function CollectDue({ customer, priced, currency, onClosed }: { customer: CustomerRef; priced: string | null; currency?: string; onClosed: () => void }) {
  const can = useCan()
  const { t, money } = useI18n()
  const [collecting, setCollecting] = useState(false)
  const canCollect = can('payments.collect')
  const balances = useCustomerBalancesQuery([customer.id], can('sales.view'))
  const due = balances.data?.[customer.id] ?? priced
  const owes = due != null && compareDecimal(due, '0') > 0

  return (
    <>
      {owes && (priced === null || canCollect) && (
        <div className="flex items-center justify-between gap-2" data-testid="collect-due">
          <span className="text-xs text-muted-foreground">{priced === null && t('pos.customer.owes', { name: customer.name, amount: money(due, currency) })}</span>
          {canCollect && (
            <Button type="button" variant="outline" size="sm" onClick={() => setCollecting(true)}>
              <HandCoinsIcon data-icon="inline-start" /> {t('pos.customer.collectDue')}
            </Button>
          )}
        </div>
      )}
      {/* Outside the condition: paying everything must not take the receipt off the screen. */}
      <ReceivePaymentDialog open={collecting} onOpenChange={setCollecting} customer={customer} returnFocus={onClosed} />
    </>
  )
}

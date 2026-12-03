import { Badge } from '@/components/ui/badge'
import { SuccessRate } from '@/features/web-orders/components/delivery-history-card'
import type { OrderRisk } from '@/features/web-orders/risk'
import { useT } from '@/i18n/use-i18n'

/**
 * BD1b: the list row's risk summary of the contact number — its delivery success rate (coloured dot)
 * or "New" when no earlier order was delivered or returned, and a "Blocked" badge.
 */
export function RiskIndicator({ risk, orderNumber }: { risk: OrderRisk | null | undefined; orderNumber: string }) {
  const t = useT()
  if (!risk) return null
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs" data-testid={`order-risk-${orderNumber}`}>
      <span className="sr-only">{t('webOrders.risk.recordOfNumber')} </span>
      {risk.success_rate === null ? (
        <span className="text-muted-foreground" title={t('webOrders.risk.newHint')}>{t('webOrders.risk.new')}</span>
      ) : (
        <SuccessRate rate={risk.success_rate} className="text-muted-foreground" />
      )}
      {risk.blocked && <Badge variant="destructive">{t('webOrders.risk.blocked')}</Badge>}
    </div>
  )
}

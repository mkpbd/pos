import { MailIcon, MessageSquareIcon } from 'lucide-react'
import { CardHead } from '@/components/common/card-head'
import { useItemWords } from '@/components/common/page-part-context'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import type { ReceiptDeliveryStatus, SaleReceiptDelivery } from '@/features/sales/api'
import { enumLabel } from '@/i18n/labels'
import { useI18n } from '@/i18n/use-i18n'

const STATUS_VARIANT: Record<ReceiptDeliveryStatus, 'success' | 'secondary' | 'destructive'> = {
  queued: 'success',
  skipped: 'secondary',
  failed: 'destructive',
}

/** POS1d: the receipt sends of a sale (newest first), recipients masked as the server gives them. */
export function ReceiptDeliveriesCard({ deliveries }: { deliveries: SaleReceiptDelivery[] }) {
  const { t, dateTime } = useI18n()
  const words = useItemWords()
  if (deliveries.length === 0) return null
  return (
    <Card role="region" aria-label={words('heading', t('sales.deliveries.title'))}>
      <CardHead title={t('sales.deliveries.title')} />
      <CardContent>
        <ul className="flex flex-col gap-2 text-sm">
          {deliveries.map((d, i) => {
            const variant = STATUS_VARIANT[d.status] ?? 'secondary'
            const Icon = d.channel === 'email' ? MailIcon : MessageSquareIcon
            return (
              <li key={`${d.created_at}-${i}`} className="flex flex-wrap items-center justify-between gap-2" data-testid="receipt-delivery">
                <span className="flex min-w-0 items-center gap-2">
                  <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="sr-only">{d.channel === 'email' ? t('sales.deliveries.email') : t('sales.deliveries.sms')}</span>
                  <span className="font-mono break-all">{d.recipient_masked}</span>
                  <Badge variant={variant}>{enumLabel(t, 'sales.deliveries.status', d.status)}</Badge>
                </span>
                <span className="text-muted-foreground">
                  {dateTime(d.created_at)}{d.created_by_name ? t('sales.deliveries.by', { name: d.created_by_name }) : ''}
                </span>
              </li>
            )
          })}
        </ul>
      </CardContent>
    </Card>
  )
}

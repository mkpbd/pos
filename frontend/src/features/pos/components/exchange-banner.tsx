import { ArrowLeftRightIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { PricedCart } from '@/features/pos/api'
import { exchangeAmounts, type ExchangeDraft } from '@/features/pos/exchange'
import { trimDecimal } from '@/lib/money'
import { useI18n } from '@/i18n/use-i18n'

/** POS1c: shown above the cart in exchange mode — what came back and how the difference settles. */
export function ExchangeBanner({ draft, priced, onCancel, disabled }: { draft: ExchangeDraft; priced: PricedCart | undefined; onCancel: () => void; disabled?: boolean }) {
  const { t, money } = useI18n()
  const c = draft.invoice.currency
  const amounts = priced ? exchangeAmounts(draft.value, priced.total) : null

  return (
    <div role="region" aria-label={t('exchange.banner.label')} className="flex flex-col gap-1 border-b bg-primary/5 px-3 py-2 text-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-center gap-2 font-medium" data-testid="exchange-banner">
          <ArrowLeftRightIcon className="size-4 shrink-0" aria-hidden />
          <span>{t('exchange.banner.title', { number: draft.invoice.number, amount: money(draft.value, c) })}</span>
        </p>
        <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={onCancel}>
          <XIcon data-icon="inline-start" /> {t('exchange.banner.cancel')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {draft.lines.map((l) => `${l.product_name} × ${trimDecimal(l.quantity)}`).join(', ')}
      </p>
      {draft.problem && <p role="alert" className="text-xs font-medium text-destructive">{draft.problem}</p>}
      {amounts && (
        <p className="text-xs" data-testid="exchange-difference">
          {amounts.settle === 'pay' && <>{t('exchange.banner.pays', { amount: money(amounts.toPay, c) })}</>}
          {amounts.settle === 'refund' && <>{t('exchange.banner.refund', { amount: money(amounts.toRefund, c) })}</>}
          {amounts.settle === 'even' && <>{t('exchange.banner.even')}</>}
        </p>
      )}
    </div>
  )
}

/** The Pay button's words in exchange mode. */
export function ExchangePayLabel({ value, priced }: { value: string; priced: PricedCart | undefined }) {
  const { t, money } = useI18n()
  if (!priced) return <>{t('exchange.pay.complete')}</>
  const amounts = exchangeAmounts(value, priced.total)
  if (amounts.settle === 'pay') return <>{t('exchange.pay.pay', { amount: money(amounts.toPay, priced.currency) })}</>
  if (amounts.settle === 'refund') return <>{t('exchange.pay.refund', { amount: money(amounts.toRefund, priced.currency) })}</>
  return <>{t('exchange.pay.complete')}</>
}

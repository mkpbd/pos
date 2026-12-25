import { BadgePercentIcon, TicketIcon, UserCheckIcon } from 'lucide-react'
import { CardHead } from '@/components/common/card-head'
import { InDesignOrder, PageItem } from '@/components/common/page-part'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import type { Sale, SaleLine, SalePerson } from '@/features/sales/api'
import { promotionKindLabel } from '@/features/sales/promotion-kind'
import { useI18n } from '@/i18n/use-i18n'
import { compareDecimal, isZeroDecimal } from '@/lib/money'

/**
 * POS1a on the admin sale page: list price → charged price with who changed or approved it, the
 * till promotion per line, and the sale's promotions, coupon, approved discount and savings.
 * Sales from before POS1a have none of these fields and render as before.
 */

const personName = (person: SalePerson | null | undefined) => person?.name ?? null

/** The Price cell: charged price; an overridden one with the list price struck through and who allowed it. */
export function LinePrice({ line, cashierName }: { line: SaleLine; cashierName: string | null }) {
  const { t, money } = useI18n()
  const charged = <span className="font-mono">{money(line.unit_price)}</span>

  if (line.price_source === 'open') {
    return (
      <div className="flex flex-col items-end">
        {charged}
        <span className="text-xs text-muted-foreground">{t('sales.pricing.open')}</span>
      </div>
    )
  }

  if (line.price_source === 'override') {
    const approver = personName(line.price_approved_by)
    const by = approver ? t('sales.pricing.approvedBy', { name: approver }) : cashierName ? t('sales.pricing.changedBy', { name: cashierName }) : t('sales.pricing.changedAtTill')
    const showList = line.list_price != null && compareDecimal(line.list_price, line.unit_price) !== 0
    return (
      <div className="flex flex-col items-end" data-testid="line-price-override">
        <span className="flex flex-wrap items-baseline justify-end gap-x-1.5">
          {showList && (
            <s className="font-mono text-xs text-muted-foreground" aria-label={t('sales.pricing.listPrice', { amount: money(line.list_price) })}>
              {money(line.list_price)}
            </s>
          )}
          {charged}
        </span>
        <span className="text-xs text-muted-foreground">{by}</span>
      </div>
    )
  }

  return charged
}

/** Under the item name: the till promotion the line got. */
export function LinePromotion({ line }: { line: SaleLine }) {
  const { money } = useI18n()
  if (!line.promotion || isZeroDecimal(line.promotion.amount)) return null
  return (
    <div className="flex items-center gap-1 text-xs text-success-soft-foreground">
      <BadgePercentIcon className="size-3 shrink-0" aria-hidden />
      <span>{line.promotion.name} −{money(line.promotion.amount)}</span>
    </div>
  )
}

/** Promotions, coupon, approved discount and savings of the sale; nothing when it had none. */
export function SaleOffersCard({ sale }: { sale: Sale }) {
  const { t, money } = useI18n()
  const promotions = sale.promotions ?? []
  const approver = personName(sale.discount_approved_by)
  const savings = sale.savings_total && !isZeroDecimal(sale.savings_total) && !sale.savings_total.startsWith('-') ? sale.savings_total : null
  if (promotions.length === 0 && !sale.coupon_code && !approver && !savings) return null

  return (
    <Card>
      <CardHead title={t('sales.offers.title')} />
      <CardContent className="flex flex-col gap-3 text-sm">
        <InDesignOrder>
          {promotions.length > 0 && (
            <PageItem id="promotions">
              <ul className="flex flex-col gap-1.5" aria-label={t('sales.offers.promotions')}>
                {promotions.map((p, i) => (
                  <li key={`${p.name}-${i}`} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <BadgePercentIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      {p.name}
                      <Badge variant="outline" className="font-normal">{promotionKindLabel(p.kind, t)}</Badge>
                    </span>
                    <span className="font-mono">−{money(p.amount, sale.currency)}</span>
                  </li>
                ))}
              </ul>
            </PageItem>
          )}
          {sale.coupon_code && (
            <PageItem id="coupon">
              {(words) => (
                <p className="flex items-center gap-2" data-testid="sale-coupon">
                  <TicketIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  {words(t('sales.offers.coupon'))} <span className="font-mono font-medium">{sale.coupon_code}</span>
                </p>
              )}
            </PageItem>
          )}
          {approver && (
            <PageItem id="approver">
              <p className="flex items-center gap-2">
                <UserCheckIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                {t('sales.offers.discountApprovedBy', { name: approver })}
              </p>
            </PageItem>
          )}
          {savings && (
            <PageItem id="savings">
              {(words) => (
                <p className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 font-medium" data-testid="sale-savings">
                  <span>{words(t('sales.offers.saved'))}</span>
                  <span className="font-mono">{money(savings, sale.currency)}</span>
                </p>
              )}
            </PageItem>
          )}
        </InDesignOrder>
      </CardContent>
    </Card>
  )
}

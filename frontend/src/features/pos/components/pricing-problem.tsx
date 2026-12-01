import { useState } from 'react'
import { ShieldCheckIcon, TagIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cartOps, type Cart } from '@/features/pos/cart-store'
import { useManagerApproval } from '@/features/pos/manager-approval-context'
import { ApiError } from '@/lib/api/client'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'

function lineIndex(error: ApiError): number | null {
  const line = Number(error.details.line)
  return Number.isInteger(line) && line >= 0 ? line : null
}

/**
 * The cart's pricing (or checkout) problem with the way out: a manager's approval, the missing
 * price, or removing the coupon. Other problems show their message only.
 */
export function PricingProblem({
  error,
  cart,
  apply,
  onEnterPrice,
}: {
  error: Error
  cart: Cart
  apply: (change: (cart: Cart) => Cart) => void
  onEnterPrice: (key: string) => void
}) {
  const { t, money } = useI18n()
  const requestApproval = useManagerApproval()
  const [asking, setAsking] = useState(false)
  const api = error instanceof ApiError ? error : null
  const index = api ? lineIndex(api) : null
  const line = index !== null ? cart.lines[index] : undefined

  const ask = async () => {
    if (!api) return
    setAsking(true)
    try {
      if (api.details.action === 'price_override' && line?.unit_price) {
        const approval = await requestApproval({
          action: 'price_override',
          description: t('pos.price.overrideRequest', { name: line.label, price: money(line.unit_price), list: money(line.price) }),
          details: { variant_id: line.variant_id, unit_price: line.unit_price },
        })
        if (approval) apply((c) => cartOps.setPrice(c, line.key, line.unit_price ?? null, approval.id))
      } else {
        const approval = await requestApproval({ action: 'discount', description: t('pos.problem.discountsRequest'), details: { scope: index !== null ? 'line' : 'invoice' } })
        if (approval) apply((c) => ({ ...c, discountApprovalId: approval.id }))
      }
    } finally {
      setAsking(false)
    }
  }

  let action: React.ReactNode = null
  let message = errorMessage(error)
  if (api?.code === 'APPROVAL_REQUIRED') {
    const price = api.details.action === 'price_override'
    message = price
      ? line ? t('pos.problem.priceApprovalLine', { name: line.label }) : t('pos.problem.priceApproval')
      : t('pos.problem.discountApproval')
    action = (
      <Button type="button" size="sm" variant="outline" disabled={asking} onClick={() => void ask()}>
        <ShieldCheckIcon data-icon="inline-start" /> {t('pos.problem.askManager')}
      </Button>
    )
  } else if (api?.code === 'APPROVAL_INVALID') {
    message = t('pos.problem.approvalExpired')
    action = (
      <Button type="button" size="sm" variant="outline" onClick={() => apply(cartOps.clearApprovals)}>
        <ShieldCheckIcon data-icon="inline-start" /> {t('pos.problem.askAgain')}
      </Button>
    )
  } else if (api?.code === 'PRICE_REQUIRED' && line) {
    message = t('pos.problem.enterPriceOf', { name: line.label })
    action = (
      <Button type="button" size="sm" variant="outline" onClick={() => onEnterPrice(line.key)}>
        <TagIcon data-icon="inline-start" /> {t('pos.price.enter')}
      </Button>
    )
  } else if (api?.code === 'COUPON_INVALID') {
    action = (
      <Button type="button" size="sm" variant="outline" onClick={() => apply((c) => ({ ...c, couponCode: null }))}>
        <XIcon data-icon="inline-start" /> {t('pos.problem.removeCoupon')}
      </Button>
    )
  }

  return (
    <div role="alert" className="flex flex-col gap-2 rounded-md bg-destructive/10 p-2 text-sm text-destructive">
      <p>{message}</p>
      {action && <div>{action}</div>}
    </div>
  )
}

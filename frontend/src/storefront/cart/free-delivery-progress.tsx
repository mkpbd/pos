import { TruckIcon } from 'lucide-react'
import { isZeroDecimal } from '@/lib/money'
import { cn } from '@/lib/utils'
import { useLocale } from '../i18n/locale'
import { formatPrice } from '../money'
import type { Cart } from '../types'
import { useCartCurrency } from './cart-helpers'

/** Zones named in the note; a store with more keeps the note short. */
const MAX_ZONES = 2

/**
 * How far the cart is from free delivery, as the server works it out (nothing when the store has no
 * threshold or a promotion already makes delivery free). Information only: the checkout decides the fee.
 */
export function FreeDeliveryProgress({ cart, className }: { cart: Cart; className?: string }) {
  const { t } = useLocale()
  const currency = useCartCurrency(cart)
  const offer = cart.free_delivery ?? null
  if (!offer) return null

  const reached = isZeroDecimal(offer.remaining)
  const zones = offer.zones.slice(0, MAX_ZONES).join(', ') + (offer.zones.length > MAX_ZONES ? '…' : '')
  const amount = formatPrice(offer.remaining, currency)
  const text = reached
    ? zones
      ? t('cart.freeDelivery.reachedIn', { zones })
      : t('cart.freeDelivery.reached')
    : zones
      ? t('cart.freeDelivery.remainingIn', { amount, zones })
      : t('cart.freeDelivery.remaining', { amount })

  return (
    <div className={cn('flex flex-col gap-2 text-sm', className)} data-testid="free-delivery-progress">
      <p className="flex items-start gap-2 font-semibold text-sf-heading">
        <TruckIcon aria-hidden className={cn('mt-0.5 size-4 shrink-0', reached ? 'text-sf-highlight' : 'text-sf-accent')} />
        {text}
      </p>
      <div role="progressbar" aria-label={t('cart.freeDelivery.label')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={offer.percent} className="h-2 overflow-hidden rounded-full bg-sf-border">
        <div className={cn('h-full rounded-full transition-[width] motion-reduce:transition-none', reached ? 'bg-sf-highlight' : 'bg-sf-accent')} style={{ width: `${offer.percent}%` }} />
      </div>
    </div>
  )
}

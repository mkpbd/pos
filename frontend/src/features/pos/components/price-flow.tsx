import type { PosItem } from '@/features/pos/api'
import { cartOps, type Cart } from '@/features/pos/cart-store'
import { useManagerApproval } from '@/features/pos/manager-approval-context'
import { PriceDialog } from '@/features/pos/components/price-dialog'
import { useI18n } from '@/i18n/use-i18n'

/** What the price dialog is for: an open-price item being added, or a line whose price changes. */
/** `quantity`: how many go in once priced (PT1 "3*"; a pack's units). */
export type PriceTarget = { kind: 'add'; item: PosItem; quantity?: string } | { kind: 'line'; key: string }

/**
 * Price entry at the till. Open-price items take the typed price directly. Another item's new
 * price is applied directly with `sales.price_override`; otherwise a manager approves it for
 * that variant (an approval already on the line covers a further change of the same line).
 */
export function PriceFlow({
  target,
  cart,
  apply,
  canOverride,
  onClose,
}: {
  target: PriceTarget
  cart: Cart
  apply: (change: (cart: Cart) => Cart) => void
  canOverride: boolean
  onClose: () => void
}) {
  const { t, money } = useI18n()
  const requestApproval = useManagerApproval()

  if (target.kind === 'add') {
    const { item } = target
    return (
      <PriceDialog
        title={t('pos.price.enterTitle')}
        description={t('pos.price.openDescription', { name: item.variant_name ? `${item.product_name} — ${item.variant_name}` : item.product_name })}
        initial={null}
        submitLabel={t('pos.price.addToSale')}
        onCancel={onClose}
        onSubmit={(price) => {
          apply((c) => cartOps.addItem(c, item, price, target.quantity ?? '1'))
          onClose()
        }}
      />
    )
  }

  const line = cart.lines.find((l) => l.key === target.key)
  if (!line) return null
  const open = line.open_price === true

  const submit = async (price: string) => {
    onClose()
    if (open || canOverride) {
      apply((c) => cartOps.setPrice(c, line.key, price, null))
      return
    }
    if (line.price_approval_id) {
      apply((c) => cartOps.setPrice(c, line.key, price, line.price_approval_id ?? null))
      return
    }
    const approval = await requestApproval({
      action: 'price_override',
      description: t('pos.price.overrideRequest', { name: line.label, price: money(price), list: money(line.price) }),
      details: { variant_id: line.variant_id, unit_price: price },
    })
    if (approval) apply((c) => cartOps.setPrice(c, line.key, price, approval.id))
  }

  return (
    <PriceDialog
      title={open ? t('pos.price.enterTitle') : t('pos.price.change')}
      description={open ? t('pos.price.openDescription', { name: line.label }) : `${t('pos.price.lineDescription', { name: line.label, list: money(line.price) })}${canOverride ? '' : ` ${t('pos.price.managerApproves')}`}`}
      initial={line.unit_price ?? (open ? null : line.price)}
      submitLabel={open || canOverride || line.price_approval_id ? t('pos.price.set') : t('common.continue')}
      onCancel={onClose}
      onSubmit={(price) => void submit(price)}
    />
  )
}

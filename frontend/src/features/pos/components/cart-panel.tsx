import { AlertTriangleIcon, Loader2Icon, MinusIcon, PlusIcon, ShoppingBasketIcon, Trash2Icon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { PricedCart, PricedLine } from '@/features/pos/api'
import { cartOps, isValidQuantity, type Cart, type CartLine } from '@/features/pos/cart-store'
import { GatedDiscount } from '@/features/pos/components/discount-gate'
import { SerialsDialog } from '@/components/common/serials-dialog'
import { DiscountButton, DiscountPopover } from '@/features/pos/components/line-controls'
import { LineMenu, LineNotes, LinePriceInfo, OffersApplied, SavingsRow } from '@/features/pos/components/price-display'
import { compareDecimal, isZeroDecimal, trimDecimal } from '@/lib/money'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/use-i18n'

/** The priced line for a cart line, only while it still describes the same product and quantity. */
function pricedFor(line: CartLine, index: number, priced: PricedCart | undefined): PricedLine | undefined {
  const p = priced?.lines[index]
  return p && p.variant_id === line.variant_id && isValidQuantity(line.quantity) && compareDecimal(trimDecimal(p.quantity), trimDecimal(line.quantity)) === 0 ? p : undefined
}

function discountText(d: { type: 'percent' | 'amount'; value: string }, money: (amount: string) => string): string {
  return d.type === 'percent' ? `−${trimDecimal(d.value)}%` : `−${money(d.value)}`
}

export function CartLines({
  cart,
  priced,
  canDiscount,
  apply,
  onChangePrice,
}: {
  cart: Cart
  priced: PricedCart | undefined
  canDiscount: boolean
  apply: (change: (cart: Cart) => Cart) => void
  /** POS1a: opens the price dialog for a line (change price / open price). */
  onChangePrice?: (key: string) => void
}) {
  const { t, money } = useI18n()
  // POS1a: without sales.discount, a manager's approval on this cart unlocks the discount controls.
  const discountAllowed = canDiscount || !!cart.discountApprovalId
  const approveDiscounts = (id: string) => apply((c) => ({ ...c, discountApprovalId: id }))

  if (cart.lines.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
        <ShoppingBasketIcon className="size-8" aria-hidden />
        {t('pos.cart.start')}
      </div>
    )
  }

  return (
    <ul className="flex min-h-0 flex-1 flex-col divide-y overflow-y-auto" aria-label={t('pos.cart.label')}>
      {cart.lines.map((line, i) => {
        const p = pricedFor(line, i, priced)
        const short = p?.available != null && compareDecimal(p.available.replace(/^-.*/, '0'), trimDecimal(line.quantity)) < 0
        const update = (patch: Partial<CartLine>) => apply((c) => ({ ...c, lines: c.lines.map((l) => (l.key === line.key ? { ...l, ...patch } : l)) }))

        return (
          <li key={line.key} className="flex flex-col gap-1.5 px-3 py-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{line.label}</div>
                <div className="text-xs text-muted-foreground">
                  <LinePriceInfo line={line} priced={p} />{line.unit_code && ` / ${line.unit_code}`}
                  {line.discount && <Badge variant="secondary" className="ml-1">{discountText(line.discount, money)}</Badge>}
                </div>
                <LineNotes priced={p} />
              </div>
              <div className="text-right font-mono text-sm font-semibold" aria-label={t('pos.line.amountOf', { name: line.label })}>
                {p ? money(p.line_total) : <Loader2Icon className="inline size-3 animate-spin" aria-label={t('pos.pricing')} />}
              </div>
            </div>
            <div className="flex items-center gap-1">
              <Button type="button" variant="outline" size="icon-sm" aria-label={t('pos.line.decrease', { name: line.label })} onClick={() => apply((c) => cartOps.step(c, line.key, -1))}><MinusIcon /></Button>
              <Input
                aria-label={t('pos.line.quantityOf', { name: line.label })}
                inputMode="decimal"
                className={cn('h-7 w-20 text-center font-mono', !isValidQuantity(line.quantity) && 'border-destructive')}
                value={line.quantity}
                onChange={(e) => update({ quantity: e.target.value })}
                onFocus={(e) => e.target.select()}
              />
              <Button type="button" variant="outline" size="icon-sm" aria-label={t('pos.line.increase', { name: line.label })} onClick={() => apply((c) => cartOps.step(c, line.key, 1))}><PlusIcon /></Button>
              {line.track_serials && <SerialsDialog label={line.label} quantity={trimDecimal(line.quantity)} serials={line.serials} onChange={(serials) => update({ serials })} />}
              <div className="ml-auto flex items-center">
                <GatedDiscount
                  allowed={discountAllowed}
                  scope="line"
                  description={t('pos.line.discountDescription', { name: line.label })}
                  onApproved={approveDiscounts}
                  value={line.discount}
                  onChange={(discount) => update({ discount })}
                  label={t('pos.line.discountOn', { name: line.label })}
                  hint={p?.max_discount_percent ? t('pos.line.maxDiscount', { percent: trimDecimal(p.max_discount_percent) }) : undefined}
                  trigger={<DiscountButton discount={line.discount} aria-label={t('pos.line.discountOn', { name: line.label })} />}
                />
                {onChangePrice && <LineMenu line={line} onChangePrice={() => onChangePrice(line.key)} onListPrice={() => apply((c) => cartOps.setPrice(c, line.key, null))} />}
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t('pos.line.remove', { name: line.label })} onClick={() => apply((c) => cartOps.remove(c, line.key))}><Trash2Icon /></Button>
              </div>
            </div>
            {short && (
              <p className="flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
                <AlertTriangleIcon className="size-3" aria-hidden /> {t('pos.line.onlyInStock', { quantity: trimDecimal(p?.available ?? '0') })}
              </p>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function CartTotals({ priced, cart, canDiscount, apply }: { priced: PricedCart; cart: Cart; canDiscount: boolean; apply: (change: (cart: Cart) => Cart) => void }) {
  const { t, money } = useI18n()
  const c = priced.currency
  const invoice = priced.invoice_discount
  const groupPercent = priced.customer && !isZeroDecimal(priced.customer.group_discount_percent) ? priced.customer.group_discount_percent : null
  const discountAllowed = canDiscount || !!cart.discountApprovalId
  // An order promotion is not the cashier's to edit; a manual discount replaces it.
  const invoiceValue = invoice && invoice.source !== 'promotion' ? { type: invoice.type, value: invoice.value } : null

  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-sm">
      <dt className="text-muted-foreground">{t('pos.totals.subtotal')}</dt>
      <dd className="text-right font-mono">{money(priced.subtotal)}</dd>
      {!isZeroDecimal(priced.item_discount_total) && (
        <>
          <dt className="text-muted-foreground">{t('pos.totals.itemDiscounts')}</dt>
          <dd className="text-right font-mono">−{money(priced.item_discount_total)}</dd>
        </>
      )}
      <dt className="flex items-center gap-1 text-muted-foreground">
        {t('pos.totals.invoiceDiscount')}
        {invoice && <Badge variant="outline">{discountText(invoice, money)}{invoice.source === 'customer_group' && ` ${t('pos.totals.groupTag')}`}{invoice.source === 'promotion' && ` ${t('pos.totals.offerTag')}`}</Badge>}
        {!discountAllowed && groupPercent ? (
          // Removing the group discount needs no approval; a manual one asks for it when priced.
          <DiscountPopover
            value={invoiceValue}
            onChange={(d) => apply((cart) => ({ ...cart, invoiceDiscount: d }))}
            label={t('pos.totals.invoiceDiscount')}
            hint={t('pos.totals.groupHint', { name: priced.customer?.name ?? '', percent: trimDecimal(groupPercent) })}
          >
            <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs">{invoice ? t('common.change') : t('common.add')}</Button>
          </DiscountPopover>
        ) : (
          <GatedDiscount
            allowed={discountAllowed}
            scope="invoice"
            description={t('pos.totals.wholeSaleDiscount')}
            onApproved={(id) => apply((cart) => ({ ...cart, discountApprovalId: id }))}
            value={invoiceValue}
            onChange={(d) => apply((cart) => ({ ...cart, invoiceDiscount: d }))}
            label={t('pos.totals.invoiceDiscount')}
            hint={groupPercent ? t('pos.totals.groupHintShort', { name: priced.customer?.name ?? '', percent: trimDecimal(groupPercent) }) : undefined}
            trigger={<Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs">{invoice ? t('common.change') : t('common.add')}</Button>}
          />
        )}
        {cart.invoiceDiscount !== undefined && groupPercent && (
          <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => apply((cart) => ({ ...cart, invoiceDiscount: undefined }))}>{t('common.reset')}</Button>
        )}
      </dt>
      <dd className="text-right font-mono">{isZeroDecimal(priced.invoice_discount_total) ? '—' : `−${money(priced.invoice_discount_total)}`}</dd>
      {priced.discount_approved_by && (
        <dd className="col-span-2 text-xs text-muted-foreground">{t('pos.totals.approvedBy', { name: priced.discount_approved_by.name })}</dd>
      )}
      <OffersApplied priced={priced} />
      <dt className="text-muted-foreground">{priced.tax_mode === 'inclusive' ? t('pos.totals.taxIncluded') : t('pos.totals.tax')}</dt>
      <dd className="text-right font-mono">{money(priced.tax_total)}</dd>
      <dt className="pt-1 text-lg font-semibold">{t('pos.total')}</dt>
      <dd className="pt-1 text-right font-mono text-2xl font-bold" data-testid="cart-total">{money(priced.total, c)}</dd>
      <SavingsRow priced={priced} />
    </dl>
  )
}

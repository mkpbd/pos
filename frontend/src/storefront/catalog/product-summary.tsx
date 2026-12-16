import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { CheckCircle2Icon, CircleAlertIcon, TagIcon, XCircleIcon } from 'lucide-react'
import { compareDecimal, subtractDecimal } from '@/lib/money'
import { cn } from '@/lib/utils'
import { useStorefront } from '../api'
import { Countdown } from '../promotions/countdown-timer'
import { useLocale } from '../i18n/locale'
import { formatPrice } from '../money'
import { usePromotionPricing } from '../promotions/display'
import type { ProductDetail, ProductVariant } from '../types'
import { DeliveryNote } from './delivery-note'
import { Price } from './price'
import { VariantSelector } from './variant-selector'
import type { Selection } from './variant-selection'

/** In stock / out of stock / low stock — "Only 2 left" when the server tells how many (P1a `stock_left`). */
export function Availability({ inStock, lowStock, stockLeft }: { inStock: boolean; lowStock: boolean; stockLeft: number | null }) {
  const { t } = useLocale()
  const [Icon, text, tone] = !inStock
    ? [XCircleIcon, t('catalog.stock.out'), 'text-sf-sale']
    : stockLeft !== null && stockLeft > 0
      ? [CircleAlertIcon, t('catalog.stock.onlyLeft', { count: stockLeft }), 'text-sf-primary-foreground']
      : lowStock
        ? [CircleAlertIcon, t('catalog.stock.low'), 'text-sf-primary-foreground']
        : [CheckCircle2Icon, t('catalog.stock.in'), 'text-sf-highlight']

  return (
    <p className={cn('flex items-center gap-1.5 text-sm font-semibold', tone)} data-testid="availability">
      <Icon aria-hidden className="size-4" />
      {text}
    </p>
  )
}

/** The product's brand line (the product page summary and the B22b Product info block). */
export function SummaryBrand({ product }: { product: ProductDetail }) {
  const { t } = useLocale()
  if (!product.brand) return null
  return (
    <p className="text-sm">
      {t('catalog.summary.brand')}{' '}
      {product.brand.slug ? (
        <Link to={`/brand/${product.brand.slug}`} className="font-semibold text-sf-link hover:underline">
          {product.brand.name}
        </Link>
      ) : (
        <span className="font-semibold text-sf-heading">{product.brand.name}</span>
      )}
    </p>
  )
}

/**
 * The price (with the promotion or sale saving), availability and SKU — announced politely as the
 * variant changes — then the promotion's name and countdown. The one price markup of the product
 * page: the summary and the B22b Price block draw it. `showSavings` off: the price alone (no
 * crossed-out price, discount or offer badge).
 */
export function SummaryPrice({ product, variant, showSavings = true }: { product: ProductDetail; variant: ProductVariant | null; showSavings?: boolean }) {
  const { store } = useStorefront()
  const { t } = useLocale()
  const inStock = variant ? variant.in_stock : product.in_stock
  const promo = usePromotionPricing(product, variant)
  const range = compareDecimal(product.price, product.price_max) !== 0
  // UX1: the saving in money, for one exact price only ("From ৳…" has several).
  const before = !showSavings ? null : promo ? (variant || !range ? promo.base : null) : variant?.on_sale ? variant.compare_at_price : null
  const now = promo ? promo.price : variant?.price
  const saved = before && now && compareDecimal(before, now) > 0 ? subtractDecimal(before, now, 2) : null

  return (
    <>
      <div aria-live="polite" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          {promo ? (
            <Price price={promo.price} compareAt={showSavings ? promo.base : null} from={!variant && range} size="lg" />
          ) : variant ? (
            <Price price={variant.price} compareAt={showSavings && variant.on_sale ? variant.compare_at_price : null} size="lg" />
          ) : (
            <Price price={product.price} priceMax={product.price_max} size="lg" />
          )}
          {!showSavings ? null : promo ? (
            promo.label && (
              <span className="rounded-full bg-sf-sale px-2.5 py-0.5 text-sm font-bold text-white sf-dark:text-sf-canvas" data-testid="promotion-badge">
                <span className="sr-only">{t('catalog.badges.offer')}</span>
                {promo.label}
              </span>
            )
          ) : variant?.on_sale && variant.discount_percent ? (
            <span className="rounded-full bg-sf-sale px-2.5 py-0.5 text-sm font-bold text-white sf-dark:text-sf-canvas">{t('catalog.badges.discount', { percent: variant.discount_percent })}</span>
          ) : null}
          {saved && (
            <span className="text-sm font-semibold text-sf-sale" data-testid="you-save">
              {t('catalog.price.youSave', { amount: formatPrice(saved, store.currency) })}
            </span>
          )}
          {store.prices_include_tax === false && <span className="text-sm">{t('catalog.summary.exclVat')}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
          <Availability inStock={inStock} lowStock={variant?.low_stock ?? false} stockLeft={variant?.stock_left ?? null} />
          {variant && (
            <p className="text-sm">
              {t('catalog.summary.sku')} <span className="font-medium text-sf-heading" data-testid="sku">{variant.sku}</span>
            </p>
          )}
        </div>
        {!variant && product.options.length > 0 && <p className="text-sm">{t('catalog.summary.chooseOptions')}</p>}
      </div>

      {promo && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-sf-card bg-sf-sale/10 px-4 py-3" data-testid="product-promotion">
          <p className="inline-flex items-center gap-2 text-sm font-bold text-sf-sale">
            <TagIcon aria-hidden className="size-4 shrink-0" />
            {promo.promotion.name}
          </p>
          {promo.promotion.show_countdown && <Countdown endsAt={promo.promotion.ends_at} />}
        </div>
      )}
    </>
  )
}

/**
 * Brand, price, availability, SKU and the variant selector — the product page and quick
 * view share it. Price, SKU and availability follow the selected variant (announced politely).
 * P1b: the delivery estimate and cash-on-delivery note follow the price, then `belowPrice` (the
 * product page's `product.below_price` builder zone).
 */
export function ProductSummary({
  product,
  variant,
  selection,
  onChoose,
  belowPrice,
}: {
  product: ProductDetail
  variant: ProductVariant | null
  selection: Selection
  onChoose: (optionName: string, value: string) => void
  belowPrice?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-5">
      <SummaryBrand product={product} />
      <SummaryPrice product={product} variant={variant} />

      <DeliveryNote delivery={product.delivery} />
      {belowPrice}

      <VariantSelector product={product} selection={selection} onChoose={onChoose} />

      {product.short_description && <p className="leading-relaxed whitespace-pre-line">{product.short_description}</p>}
    </div>
  )
}

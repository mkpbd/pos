import { PageFields, PageItem } from '@/components/common/page-part'
import { Badge } from '@/components/ui/badge'
import { useAuth } from '@/features/auth/use-auth'
import type { Product } from '@/features/products/api'
import { priceRange, stockOf } from '@/features/products/product-stock'
import { useI18n } from '@/i18n/use-i18n'

/**
 * PE1: a saved product at a glance, above its form: price, stock and its variants (or its SKU),
 * from the product the page already holds. Variants turned off are left out of price and stock.
 */
export function ProductSummary({ product }: { product: Product }) {
  const { t, money } = useI18n()
  const currency = useAuth().organization?.base_currency
  const on = product.variants.filter((v) => v.is_active)
  const counted = on.length ? on : product.variants
  const stock = product.type === 'standard' && product.track_stock ? stockOf(counted) : null
  const off = product.variants.length - on.length
  const only = product.variants.length === 1 ? product.variants[0] : undefined

  return (
    <PageFields as="dl" className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-lg border bg-card px-4 py-3 text-sm sm:grid-cols-3" aria-label={t('products.summary.label')}>
      <PageItem id="price">
        {(words) => (
          <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">{words(t('products.summary.price'))}</dt>
            <dd className="truncate font-mono font-medium">{priceRange(counted.map((v) => v.selling_price), money, currency)}</dd>
          </div>
        )}
      </PageItem>
      {stock && (
        <PageItem id="stock">
          {(words) => (
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">{words(t('products.summary.stock'))}</dt>
              <dd className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-medium">
                  {stock.total} <span className="font-sans text-xs font-normal text-muted-foreground">{product.unit?.code}</span>
                </span>
                {stock.state && <Badge variant={stock.state === 'out' ? 'destructive' : 'warning'}>{t(`products.stock.${stock.state}`)}</Badge>}
              </dd>
            </div>
          )}
        </PageItem>
      )}
      {only ? (
        <PageItem id="sku">
          {(words) => (
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">{words(t('products.summary.sku'))}</dt>
              <dd className="truncate font-medium"><span className="font-mono">{only.sku}</span></dd>
            </div>
          )}
        </PageItem>
      ) : (
        <PageItem id="variants">
          {(words) => (
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">{words(t('products.summary.variants'))}</dt>
              <dd className="truncate font-medium">
                {t('products.summary.variantCount', { count: on.length })}
                {off > 0 && <span className="ml-1 text-xs font-normal text-muted-foreground">{t('products.summary.variantsOff', { count: off })}</span>}
              </dd>
            </div>
          )}
        </PageItem>
      )}
    </PageFields>
  )
}

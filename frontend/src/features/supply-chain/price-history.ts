import { useQuery } from '@tanstack/react-query'
import type { TrendPoint } from '@/components/common/charts/trend-chart'
import { api } from '@/lib/api/client'
import { supplyKeys } from '@/features/supply-chain/api'
import { compareDecimal, trimDecimal } from '@/lib/money'

/**
 * SC8: supplier price history of a variant (purchases.view + products.view_cost). Prices are net
 * per stock unit; the server computes every statistic.
 */

export const PRICE_HISTORY_PERMISSION = 'products.view_cost'

export type PriceSource = 'goods_receipt' | 'supplier_quote' | 'catalog'

export type PricePoint = { supplier_id: string; unit_cost: string; source_type: PriceSource; source_id: string | null; recorded_on: string }

export type SupplierPriceStats = {
  supplier: { id: string; code: string | null; name: string | null }
  points: number
  last: string
  last_recorded_on: string
  min: string
  max: string
  average: string
  /** Latest vs. the latest on or before 90 days ago (%); null without a point that old. */
  change_90d_percent: string | null
}

export type PriceHistory = {
  variant_id: string
  points: PricePoint[]
  suppliers: SupplierPriceStats[]
  cheapest_supplier: { supplier: SupplierPriceStats['supplier']; unit_cost: string; recorded_on: string } | null
}

export function usePriceHistoryQuery(variantId: string, enabled = true) {
  return useQuery({
    queryKey: [...supplyKeys.all, 'price-history', variantId],
    queryFn: ({ signal }) => api.get<PriceHistory>('/purchasing/price-history', { signal, query: { variant_id: variantId } }).then((r) => r.data),
    enabled,
  })
}

export const SOURCE_LABELS: Record<PriceSource, string> = { goods_receipt: 'Receipt', supplier_quote: 'Quote', catalog: 'Catalog' }

const dayLabel = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T00:00:00`).toLocaleDateString('en-GB', options)

/** One supplier's points as chart points (oldest first, as the API sends them). */
export function supplierTrend(points: PricePoint[], supplierId: string): TrendPoint[] {
  return points
    .filter((p) => p.supplier_id === supplierId)
    .map((p, i) => ({
      key: `${i}-${p.recorded_on}`,
      label: dayLabel(p.recorded_on, { day: 'numeric', month: 'short' }),
      longLabel: `${dayLabel(p.recorded_on, { day: 'numeric', month: 'short', year: 'numeric' })} · ${SOURCE_LABELS[p.source_type] ?? p.source_type}`,
      values: { cost: p.unit_cost },
    }))
}

/** "+5.2 %" (up = dearer, red), "−3 %" (down = cheaper, green), "0 %"; null without a value. */
export function priceChange(percent: string | null | undefined): { text: string; direction: 'up' | 'down' | 'flat' } | null {
  if (percent === null || percent === undefined || percent === '') return null
  const sign = compareDecimal(percent, '0')
  const value = trimDecimal(percent.replace('-', '')) || '0'
  return sign > 0 ? { text: `+${value} %`, direction: 'up' } : sign < 0 ? { text: `−${value} %`, direction: 'down' } : { text: '0 %', direction: 'flat' }
}

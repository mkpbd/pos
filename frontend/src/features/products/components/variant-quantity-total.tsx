import { useWatch, type Control } from 'react-hook-form'
import { STOCK_QUANTITY, type VariantGridValues } from '@/features/products/variant-grid'
import { useT } from '@/i18n/use-i18n'
import { addDecimal, isZeroDecimal, sumDecimals, trimDecimal } from '@/lib/money'

/** Quantities typed for saved variants, by variant id. New rows keep theirs in the grid (`opening_stock`). */
export type QuantityValues = { add: Record<string, string> }

type Props = { grid: Control<VariantGridValues>; quantities: Control<QuantityValues> }

/** Everything typed in the quantity column, saved and new rows together (exact decimals; unfinished values are left out). */
function useTypedTotal({ grid, quantities }: Props): string {
  const rows = useWatch({ control: grid, name: 'variants' }) ?? []
  const add = useWatch({ control: quantities, name: 'add' }) ?? {}
  const typed = rows.filter((r) => !r.removed).map((r) => ((r.id ? add[r.id] : r.opening_stock) ?? '').trim())
  return trimDecimal(sumDecimals(typed.filter((q) => STOCK_QUANTITY.test(q)), 3))
}

/** The typed total, for the table's total row. Its own component, so typing does not render the whole grid. */
export function TypedTotal(props: Props) {
  return <>{useTypedTotal(props)}</>
}

/** "In stock 6 · adding 14 · after saving 20". `inStock` null = not known, or shown for another store. */
export function QuantitySummary({ inStock, ...props }: Props & { inStock: string | null }) {
  const t = useT()
  const adding = useTypedTotal(props)
  if (isZeroDecimal(adding)) return null
  return (
    <p className="text-sm font-medium tabular-nums" aria-live="polite" data-testid="quantity-summary">
      {inStock === null ? t('products.grid.qtyAdding', { adding }) : t('products.grid.qtySummary', { now: inStock, adding, after: trimDecimal(addDecimal(inStock, adding, 3)) })}
    </p>
  )
}

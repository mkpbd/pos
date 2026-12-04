/*
 * B8a: where a chart's numbers come from. "Your numbers" is the data grid (B6); the store sources
 * (products per category, customer ratings) are counted by the server, so the grid is replaced by
 * a read-only preview of what the store has now (POST /builder/resolve for this chart).
 */

import { useQuery } from '@tanstack/react-query'
import { DatabaseIcon } from 'lucide-react'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import type { ChartDataSource, ChartElementNode, ChartStoreData } from '@/storefront/builder/types'
import { resolvePreview } from '../api'
import { ChoiceField } from './pickers'

const DATA_SOURCES: readonly { value: ChartDataSource; label: AdminMessageKey; hint: AdminMessageKey }[] = [
  { value: 'manual', label: 'builderInspector.chart.manual', hint: 'builderInspector.chart.manualHint' },
  { value: 'store.products_per_category', label: 'builderInspector.chart.perCategory', hint: 'builderInspector.chart.perCategoryHint' },
  { value: 'store.rating_breakdown', label: 'builderInspector.chart.ratings', hint: 'builderInspector.chart.ratingsHint' },
]

export function DataSourceField({ value, onChange, error }: { value: ChartDataSource; onChange: (value: ChartDataSource) => void; error?: string }) {
  const t = useT()
  const hint = DATA_SOURCES.find((s) => s.value === value)?.hint
  return (
    <ChoiceField
      label={t('builderInspector.chart.from')}
      value={value}
      error={error}
      hint={hint ? t(hint) : undefined}
      options={DATA_SOURCES.map(({ value: v, label }) => ({ value: v, label: t(label) }))}
      onChange={onChange}
    />
  )
}

/** What the store counts for this chart now, as a small read-only table. */
export function StoreChartPreview({ node }: { node: ChartElementNode }) {
  const t = useT()
  const { data_source: source = 'manual', source_product_id = null } = node.props
  const query = useQuery({
    queryKey: ['store-builder', 'chart-source', source, source_product_id] as const,
    queryFn: ({ signal }) =>
      resolvePreview({ elements: [{ id: node.id, type: 'chart', props: { ...node.props }, translations: node.translations ?? {} }], media_ids: [] }, signal).then(
        (result) => (result.data[node.id] ?? null) as ChartStoreData | null,
      ),
    staleTime: 30_000,
    retry: false,
  })
  const data = query.data
  const series = data?.series[0]
  const empty = !query.isPending && !query.isError && (!data || data.state === 'empty' || !series || data.labels.length === 0)

  return (
    <section aria-labelledby={`${node.id}-store-preview`} className="flex flex-col gap-2 rounded-md border bg-muted/30 p-3" data-testid="chart-store-preview">
      <h3 id={`${node.id}-store-preview`} className="flex items-center gap-1.5 text-sm font-medium">
        <DatabaseIcon className="size-4 text-muted-foreground" aria-hidden /> {t('builderInspector.chart.fromStore')}
      </h3>
      {query.isPending ? (
        <p className="text-sm text-muted-foreground" role="status">{t('builderInspector.chart.counting')}</p>
      ) : query.isError ? (
        <p className="text-sm text-muted-foreground" role="status">{t('builderInspector.chart.loadFailed')}</p>
      ) : empty ? (
        <p className="text-sm text-muted-foreground" role="status">
          {t(source === 'store.rating_breakdown' ? 'builderInspector.chart.noReviews' : 'builderInspector.chart.noCategories')}
        </p>
      ) : (
        <table className="w-full text-sm">
          <caption className="sr-only">{t('builderInspector.chart.caption')}</caption>
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th scope="col" className="py-1 font-medium">{t(source === 'store.rating_breakdown' ? 'builderInspector.chart.rating' : 'builderInspector.chart.category')}</th>
              <th scope="col" className="py-1 text-right font-medium">{series!.name}</th>
            </tr>
          </thead>
          <tbody>
            {data!.labels.map((label, i) => (
              <tr key={`${label}-${i}`} className="border-t">
                <th scope="row" className="py-1 text-left font-normal">{label}</th>
                <td className="py-1 text-right tabular-nums">{(series!.values[i] ?? 0).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="text-xs text-muted-foreground">{t('builderInspector.chart.readOnly')}</p>
    </section>
  )
}

import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { ReorderForecast } from '@/features/supply-chain/api'
import { forecastExplanation } from '@/features/supply-chain/forecast'
import { useT } from '@/i18n/use-i18n'
import { trimDecimal } from '@/lib/money'

const show = (v: string | null | undefined) => (v === null || v === undefined || v === '' ? '—' : trimDecimal(v) || '0')

/** SC8: the average-per-day cell of a reorder row; opens how the forecast was worked out. */
export function ForecastPopover({ forecast, avgDaily, unit, name }: { forecast: ReorderForecast | undefined; avgDaily: string; unit: string; name: string }) {
  const t = useT()
  if (!forecast) return <span className="font-mono">{avgDaily}</span>
  const seasonal = forecast.method_used === 'seasonal'
  const rows: [string, string][] = [
    [t('supplyChain.forecast.method'), seasonal ? t('supplyChain.forecast.seasonal') : t('supplyChain.forecast.recentSales')],
    [t('supplyChain.forecast.recentPerDay'), show(forecast.recent_avg)],
    [t('supplyChain.forecast.lastYearPerDay'), show(forecast.last_year_avg)],
    [t('supplyChain.forecast.trendLabel'), forecast.trend ? `×${trimDecimal(forecast.trend)}` : '—'],
    [t('supplyChain.forecast.eventUplift'), forecast.event_uplift_percent ? `${trimDecimal(forecast.event_uplift_percent) || '0'} %` : '—'],
    [t('supplyChain.forecast.finalPerDay'), show(forecast.avg_daily)],
  ]

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="h-7 px-1.5 font-mono underline decoration-dotted underline-offset-4" aria-label={t('supplyChain.forecast.aria', { name })}>
          {avgDaily}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80" aria-label={t('supplyChain.forecast.aria', { name })}>
        <p className="font-medium">{t('supplyChain.forecast.title', { qty: trimDecimal(forecast.avg_daily) || '0', unit })}</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right font-mono">{value}</dd>
            </div>
          ))}
        </dl>
        <ul className="flex list-disc flex-col gap-0.5 pl-4 text-xs text-muted-foreground">
          {forecastExplanation(forecast, unit).map((line) => <li key={line}>{line}</li>)}
        </ul>
      </PopoverContent>
    </Popover>
  )
}

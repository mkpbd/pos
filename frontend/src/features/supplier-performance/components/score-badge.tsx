import { Badge } from '@/components/ui/badge'
import { formatScore, scoreBand } from '@/features/supplier-performance/performance'
import { useT } from '@/i18n/use-i18n'

const BAND_KEY = { success: 'good', warning: 'fair', destructive: 'poor', outline: 'noData' } as const

/** 0–100 supplier score with its band ("82 · Good"); "No data" when nothing could be measured. */
export function ScoreBadge({ score }: { score: string | null | undefined }) {
  const t = useT()
  const band = scoreBand(score)
  const label = t(`supplierPerformance.band.${BAND_KEY[band.variant]}`)
  const value = formatScore(score)
  return (
    <Badge variant={band.variant} title={value === '—' ? t('supplierPerformance.score.notEnough') : t('supplierPerformance.score.title', { value })}>
      {value === '—' ? label : `${value} · ${label}`}
    </Badge>
  )
}

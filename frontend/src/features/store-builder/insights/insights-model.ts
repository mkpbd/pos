import { shiftDate, todayIn } from '@/features/promotions/report'
import { currentI18n, translate } from '@/i18n/use-i18n'
import type { HeatCell, InsightsDevice, InsightsSection, InsightsTotals, VitalKey, VitalRating } from './insights-api'

/*
 * B15 insights in plain words: the headline sentence, the period presets, the heat map's colour
 * steps and the words for where people click ("top right"). Pure functions — the panel, the
 * canvas overlay and the tests share them.
 */

/* ------------------------------------------------------------------------------- numbers ----- */

/** 1240 → "1,240" (English as before; Bangla with its grouping and Latin digits). */
export const formatCount = (n: number): string => {
  const i18n = currentI18n()
  return i18n.locale === 'bn' ? i18n.number(n) : n.toLocaleString('en-US')
}

/** 3.14159 → "3.1 %" (a no-break space keeps the sign with its number); null → "—". */
export function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  const rounded = Math.abs(value) >= 10 ? Math.round(value) : Math.round(value * 10) / 10
  return `${rounded.toLocaleString('en-US')} %`
}

/** Orders per 100 different visitors: the server's figure, else worked out from the counts. */
export function conversionOf(totals: Pick<InsightsTotals, 'conversion' | 'orders' | 'unique_visitors'>): number | null {
  if (totals.conversion !== null) return totals.conversion
  return totals.unique_visitors > 0 ? (totals.orders / totals.unique_visitors) * 100 : null
}

/** "1,240 people saw this page; 38 ordered (3.1 %)." */
export function headline(totals: InsightsTotals, noun = translate('builderPanels.review.page')): string {
  if (totals.unique_visitors === 0 && totals.views === 0) return translate('builderPanels.insights.headline.none', { noun })
  const people = totals.unique_visitors > 0 ? totals.unique_visitors : totals.views
  if (totals.orders === 0) return translate('builderPanels.insights.headline.noOrders', { count: people, noun })
  return translate('builderPanels.insights.headline.orders', { count: people, noun, orders: formatCount(totals.orders), percent: formatPercent(conversionOf(totals)) })
}

/* ------------------------------------------------------------------------------- period ------ */

export type PeriodPreset = '7' | '30' | '90'
/** A list entry whose label is read in the admin's language whenever it is shown. */
function labelled<V extends string>(value: V, key: Parameters<typeof translate>[0]): { value: V; label: string } {
  return {
    value,
    get label() {
      return translate(key)
    },
  }
}

export const PERIOD_PRESETS: { value: PeriodPreset; label: string }[] = [
  labelled('7', 'builderPanels.insights.preset.7'),
  labelled('30', 'builderPanels.insights.preset.30'),
  labelled('90', 'builderPanels.insights.preset.90'),
]

/** The server keeps visits for 90 days and answers at most 365 days at once. */
export const MAX_RANGE_DAYS = 365

export function presetPeriod(preset: PeriodPreset, timeZone: string | undefined, now = new Date()): { from: string; to: string } {
  const to = todayIn(timeZone, now)
  return { from: shiftDate(to, -(Number(preset) - 1)), to }
}

export function matchPeriod(range: { from: string; to: string }, timeZone: string | undefined, now = new Date()): PeriodPreset | null {
  return PERIOD_PRESETS.find((p) => {
    const r = presetPeriod(p.value, timeZone, now)
    return r.from === range.from && r.to === range.to
  })?.value ?? null
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const dayNumber = (date: string) => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return Date.UTC(y, m - 1, d) / 86_400_000
}

/** Why a custom period can't be used (null = fine). */
export function periodProblem(from: string, to: string): string | null {
  if (!DATE.test(from) || !DATE.test(to)) return translate('builderPanels.insights.problem.dates')
  if (from > to) return translate('builderPanels.insights.problem.order')
  if (dayNumber(to) - dayNumber(from) + 1 > MAX_RANGE_DAYS) return translate('builderPanels.insights.problem.long', { max: String(MAX_RANGE_DAYS) })
  return null
}

export const DEVICE_FILTERS: { value: InsightsDevice; label: string }[] = [
  labelled('all', 'builderPanels.insights.device.all'),
  labelled('desktop', 'builderPanels.insights.device.desktop'),
  labelled('tablet', 'builderPanels.insights.device.tablet'),
  labelled('mobile', 'builderPanels.insights.device.mobile'),
]

/* ------------------------------------------------------------------------------- web vitals -- */

function vital(key: VitalKey): { key: VitalKey; name: string; question: string; explain: string } {
  return {
    key,
    get name() {
      return translate(`builderPanels.insights.vital.${key}`)
    },
    get question() {
      return translate(`builderPanels.insights.vital.${key}.question`)
    },
    get explain() {
      return translate(`builderPanels.insights.vital.${key}.explain`)
    },
  }
}

export const VITALS: { key: VitalKey; name: string; question: string; explain: string }[] = [vital('lcp'), vital('inp'), vital('cls')]

export const RATING_LABEL: Record<VitalRating, string> = {
  get good() {
    return translate('builderPanels.insights.rating.good')
  },
  get needs_improvement() {
    return translate('builderPanels.insights.rating.needs_improvement')
  },
  get poor() {
    return translate('builderPanels.insights.rating.poor')
  },
}

export function formatVital(key: VitalKey, value: number | null): string {
  if (value === null) return '—'
  if (key === 'cls') return (Math.round(value * 100) / 100).toString()
  return value >= 1000 ? `${(Math.round(value / 100) / 10).toLocaleString('en-US')} s` : `${Math.round(value)} ms`
}

/* ------------------------------------------------------------------------------- heat map ---- */

/** Sequential single-hue steps (light → dark, validated as an ordinal ramp on a light surface). */
export const HEAT_COLORS = ['#86b6ef', '#5598e7', '#2a78d6', '#1c5cab', '#0d366b'] as const

export const GRID = 20

export function heatMax(heat: Record<string, HeatCell[]>): number {
  let max = 0
  for (const cells of Object.values(heat)) for (const [, , clicks] of cells) if (clicks > max) max = clicks
  return max
}

/** The colour step (0–4) of a cell with `clicks` when the busiest cell has `max`. */
export function heatStep(clicks: number, max: number): number {
  if (max <= 0 || clicks <= 0) return 0
  return Math.min(HEAT_COLORS.length - 1, Math.max(0, Math.ceil((clicks / max) * HEAT_COLORS.length) - 1))
}

/** The legend: each step's click range ("1–4", "5–8", …), steps that hold no whole number left out. */
export function heatLegend(max: number): { color: string; label: string }[] {
  if (max <= 0) return []
  const steps = HEAT_COLORS.length
  const out: { color: string; label: string }[] = []
  for (let i = 0; i < steps; i++) {
    const low = Math.floor((max * i) / steps) + 1
    const high = Math.floor((max * (i + 1)) / steps)
    if (high < low) continue
    out.push({ color: HEAT_COLORS[i]!, label: low === high ? formatCount(low) : `${formatCount(low)}–${formatCount(high)}` })
  }
  return out
}

const ROWS = ['top', 'middle', 'bottom'] as const
const COLUMNS = ['left', 'centre', 'right'] as const

/** Where a cell is, in words ("top left", "middle", "bottom right"). */
export function placeWords(cx: number, cy: number): string {
  const row = ROWS[Math.min(2, Math.floor((cy * 3) / GRID))]!
  const column = COLUMNS[Math.min(2, Math.floor((cx * 3) / GRID))]!
  return translate(`builderPanels.insights.place.${row}_${column}`)
}

export type ClickSpot = { place: string; clicks: number; share: number }

/** A section's clicks, grouped into nine areas, busiest first (at most `limit`). */
export function clickSpots(cells: HeatCell[], limit = 3): { total: number; spots: ClickSpot[] } {
  const total = cells.reduce((sum, [, , clicks]) => sum + clicks, 0)
  const byPlace = new Map<string, number>()
  for (const [cx, cy, clicks] of cells) {
    const place = placeWords(cx, cy)
    byPlace.set(place, (byPlace.get(place) ?? 0) + clicks)
  }
  const spots = [...byPlace.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([place, clicks]) => ({ place, clicks, share: total > 0 ? (clicks / total) * 100 : 0 }))
  return { total, spots }
}

/** Sections sorted by "people who saw it" (most first; ties keep the page order). */
export function sectionsBySeen(sections: InsightsSection[]): InsightsSection[] {
  return sections.map((s, i) => ({ s, i })).sort((a, b) => b.s.views - a.s.views || a.i - b.i).map(({ s }) => s)
}

/** "Seen by 72 % of visits" style bars: a width 0–100 from a percentage (null = 0). */
export const barWidth = (value: number | null): number => (value === null || !Number.isFinite(value) ? 0 : Math.max(0, Math.min(100, value)))

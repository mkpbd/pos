import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, toPaginated, type Paginated } from '@/lib/api/client'
import { supplyKeys, type ReorderForecast } from '@/features/supply-chain/api'
import { translate } from '@/i18n/use-i18n'
import { compareDecimal, isZeroDecimal, trimDecimal } from '@/lib/money'

/**
 * SC8: seasonal reorder forecast. Demand events (Ramadan, Eid, …) lift the daily demand of the
 * days they cover; the server does every calculation, this file only explains it.
 */

/** Names the event form offers; the owner enters the dates each year (no Hijri calculation). */
export const DEMAND_EVENT_PRESETS = ['Ramadan', 'Eid-ul-Fitr', 'Eid-ul-Adha', 'Pohela Boishakh', 'Durga Puja', 'Winter'] as const

export type DemandEvent = {
  id: string
  name: string
  starts_on: string
  ends_on: string
  /** −90 … 500 (decimal string). */
  uplift_percent: string
  /** null = every category. */
  category_ids: string[] | null
  /** Names of category_ids (reads only). */
  categories?: { id: string; name: string | null }[] | null
  notes: string | null
}

export type DemandEventInput = Omit<DemandEvent, 'id' | 'categories'>

const eventKeys = { list: [...supplyKeys.all, 'demand-events'] as const }

export function useDemandEventsQuery() {
  return useQuery<Paginated<DemandEvent>>({
    queryKey: eventKeys.list,
    queryFn: ({ signal }) => api.get<DemandEvent[]>('/purchasing/demand-events', { signal, query: { per_page: 100 } }).then(toPaginated),
  })
}

function useInvalidateEvents() {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: eventKeys.list })
    void queryClient.invalidateQueries({ queryKey: supplyKeys.suggestions })
  }
}

export function useSaveDemandEventMutation() {
  const invalidate = useInvalidateEvents()
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: DemandEventInput }) =>
      (id ? api.put<DemandEvent>(`/purchasing/demand-events/${id}`, input) : api.post<DemandEvent>('/purchasing/demand-events', input)).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useDeleteDemandEventMutation() {
  const invalidate = useInvalidateEvents()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/purchasing/demand-events/${id}`).then(() => undefined),
    onSuccess: invalidate,
  })
}

/** "+30 %" / "−20 %" (null for none). */
export function upliftLabel(percent: string | null | undefined): string | null {
  if (!percent || isZeroDecimal(percent)) return null
  const value = trimDecimal(percent.replace('-', ''))
  return `${percent.startsWith('-') ? '−' : '+'}${value} %`
}

/** True when demand events raise the forecast. */
export const eventLifts = (f: ReorderForecast | undefined): boolean => !!f?.event_uplift_percent && compareDecimal(f.event_uplift_percent, '0') > 0

/** The forecast in short plain sentences, in the order the server works it out (in the language on screen). */
export function forecastExplanation(f: ReorderForecast, unit: string): string[] {
  const perDay = (v: string | null) => translate('supplyChain.forecast.perDay', { qty: trimDecimal(v ?? '0') || '0', unit: unit || translate('supplyChain.units') })
  const lines: string[] = []
  if (f.method_used === 'seasonal') {
    lines.push(translate('supplyChain.forecast.recent', { perDay: perDay(f.recent_avg) }))
    lines.push(translate('supplyChain.forecast.lastYear', { perDay: perDay(f.last_year_avg) }))
    if (f.trend) lines.push(translate('supplyChain.forecast.trend', { trend: trimDecimal(f.trend), perDay: perDay(f.seasonal_avg) }))
    lines.push(translate('supplyChain.forecast.blend'))
  } else {
    lines.push(translate('supplyChain.forecast.basedOnRecent', { perDay: perDay(f.recent_avg) }))
    lines.push(translate('supplyChain.forecast.noHistory'))
  }
  const uplift = upliftLabel(f.event_uplift_percent)
  if (uplift) lines.push(translate('supplyChain.forecast.events', { uplift }))
  lines.push(translate('supplyChain.forecast.planned', { perDay: perDay(f.avg_daily) }))
  return lines
}

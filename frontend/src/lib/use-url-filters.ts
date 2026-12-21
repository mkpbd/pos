import { useLocation, useSearchParams } from 'react-router'

/**
 * List filters kept in the URL (PS-02), so Back from a detail page, a reload or a shared link
 * shows the same view. A value equal to its default is left out of the URL. Updates replace
 * the history entry: typing in a search box does not add one entry per key.
 */
export function useUrlFilters<T extends Record<string, string>>(defaults: T) {
  const [params, setParams] = useSearchParams()
  const values = Object.fromEntries(Object.keys(defaults).map((k) => [k, params.get(k) ?? defaults[k]])) as T

  const setFilters = (next: Partial<T>) => {
    const merged: Record<string, string> = { ...values, ...next }
    setParams(Object.fromEntries(Object.entries(merged).filter(([k, v]) => v !== '' && v !== defaults[k])), { replace: true })
  }

  return [values, setFilters] as const
}

/** A page number from a URL value: 1 when missing or not a positive number. */
export const pageFrom = (value: string) => Math.max(1, Math.floor(Number(value)) || 1)

/** Router state for a link from a filtered list to its detail page (see `useBackTo`). */
export function useListState(): { back: string } {
  const location = useLocation()
  return { back: location.pathname + location.search }
}

/**
 * Where a detail page's back arrow goes: the filtered list it was opened from, when that list
 * is under `fallback`; otherwise `fallback` itself (opened from elsewhere or by URL).
 */
export function useBackTo(fallback: string): string {
  const state = useLocation().state as { back?: unknown } | null
  const back = state?.back
  return typeof back === 'string' && (back === fallback || back.startsWith(`${fallback}?`)) ? back : fallback
}

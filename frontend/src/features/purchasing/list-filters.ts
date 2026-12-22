import { useSearchParams } from 'react-router'
import { useDebouncedValue } from '@/lib/use-debounced-value'

/**
 * UX-PU-02 – UX-PU-04: a purchasing list's search, filters and page live in the URL, so Back from a
 * document returns to the same list. Changing a filter goes back to page 1. `q` is the search box,
 * debounced before it reaches the server.
 */
export function useListFilters<K extends string>(keys: readonly K[]) {
  const [params, setParams] = useSearchParams()
  const values = Object.fromEntries(['q', ...keys].map((k) => [k, params.get(k) ?? ''])) as Record<K | 'q', string>
  const page = Math.max(1, Number(params.get('page')) || 1)
  const search = useDebouncedValue(values.q.trim())

  const update = (next: Record<string, string | number>, keepPage: boolean) => {
    const merged = new URLSearchParams(params)
    for (const [key, value] of Object.entries(next)) {
      if (value === '' || (key === 'page' && Number(value) <= 1)) merged.delete(key)
      else merged.set(key, String(value))
    }
    if (!keepPage) merged.delete('page')
    setParams(merged, { replace: true })
  }

  /** What the server is asked: the debounced search and every filter that is set. */
  const query: Record<string, string> = Object.fromEntries(
    [['search', search] as const, ...keys.map((k) => [k, values[k]] as const)].filter(([, v]) => v !== ''),
  )

  return {
    values,
    page,
    query,
    filtered: Object.keys(query).length > 0,
    set: (next: Partial<Record<K | 'q', string>>) => update(next as Record<string, string>, false),
    setPage: (next: number) => update({ page: next }, true),
    clear: () => update(Object.fromEntries(['q', ...keys].map((k) => [k, ''])), false),
  }
}

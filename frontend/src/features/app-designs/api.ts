import { useQuery, type QueryClient } from '@tanstack/react-query'
import { authKeys } from '@/features/auth/api'
import type { DocumentSummary } from '@/features/store-builder/api'
import { api } from '@/lib/api/client'
import type { Locale } from '@/lib/i18n/locales'
import type { BuilderPage } from '@/storefront/builder/types'

export const appDesignKeys = {
  all: ['app-designs'] as const,
  list: ['app-designs', 'list'] as const,
  page: (page: string, version: number, locale: string) => ['app-designs', 'page', page, version, locale] as const,
}

/** GET /app-designs/{page}: the live design's layout and words in one language (no business data). */
export function useAppDesignQuery(page: string, version: number, locale: Locale) {
  return useQuery<BuilderPage>({
    queryKey: appDesignKeys.page(page, version, locale),
    queryFn: ({ signal }) => api.get<BuilderPage>(`/app-designs/${page}`, { query: { lang: locale }, signal }).then((r) => r.data),
    // A published version never changes; a new one has another number (auth/me). So it is not asked for
    // again when everything else is (another branch, the connection back).
    staleTime: 'static',
    // The page keeps standing while another language loads.
    placeholderData: (previous) => previous,
    // Nobody waits long for a design: after one quick second try the original page shows.
    retry: 1,
    retryDelay: 300,
  })
}

/** A page this user may open and design; `document` is its design, live or not (null: none yet). */
export type AppDesignEntry = { page: string; title: string; route: string; document: DocumentSummary | null }

/** GET /app-designs (`app_design.manage`): the pages that can be designed, with their designs. */
export const fetchAppDesigns = (signal?: AbortSignal) => api.get<AppDesignEntry[]>('/app-designs', { signal }).then((r) => r.data)

export function useAppDesignsQuery(enabled = true) {
  return useQuery({ queryKey: appDesignKeys.list, queryFn: ({ signal }) => fetchAppDesigns(signal), enabled })
}

/** After a design went live or was taken off: which version each page shows comes with the signed-in user (auth/me). */
export function refreshAppDesigns(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: appDesignKeys.list })
  void queryClient.invalidateQueries({ queryKey: authKeys.me })
}

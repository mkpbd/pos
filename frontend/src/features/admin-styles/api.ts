import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { authKeys } from '@/features/auth/api'
import { api } from '@/lib/api/client'
import type { AdminStyles } from './types'

export type AdminStylesState = {
  settings: AdminStyles
  draft_revision: number
  has_unpublished_changes: boolean
  draft_updated_at: string | null
  published: { number: number; published_at: string | null } | null
}

export type AdminStylesVersion = { id: string; number: number; published_at: string | null; created_by: { id: string; name: string } | null }

const keys = { state: ['app-styles'] as const, versions: ['app-styles', 'versions'] as const }

export function useAdminStylesQuery() {
  return useQuery({ queryKey: keys.state, queryFn: ({ signal }) => api.get<AdminStylesState>('/app-styles', { signal }).then((r) => r.data) })
}

export function useAdminStylesVersionsQuery() {
  return useQuery({ queryKey: keys.versions, queryFn: ({ signal }) => api.get<AdminStylesVersion[]>('/app-styles/versions', { signal }).then((r) => r.data) })
}

/** Every change names the revision it started from; a newer one on the server is 409 DRAFT_CONFLICT. */
export type StylesChange =
  | { do: 'save'; revision: number; settings: AdminStyles }
  | { do: 'publish' | 'discard'; revision: number }
  | { do: 'restore'; revision: number; version: string }

function send(change: StylesChange) {
  const { revision } = change
  switch (change.do) {
    case 'save': return api.put<AdminStylesState>('/app-styles/draft', { revision, settings: change.settings })
    case 'restore': return api.post<AdminStylesState>(`/app-styles/versions/${encodeURIComponent(change.version)}/restore`, { revision })
    default: return api.post<AdminStylesState>(`/app-styles/${change.do}`, { revision })
  }
}

export function useAdminStylesMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (change: StylesChange) => send(change).then((r) => r.data),
    onSuccess: (state, change) => {
      queryClient.setQueryData(keys.state, state)
      if (change.do !== 'publish') return
      void queryClient.invalidateQueries({ queryKey: keys.versions })
      // What everybody wears comes with the signed-in user.
      return queryClient.invalidateQueries({ queryKey: authKeys.me })
    },
  })
}

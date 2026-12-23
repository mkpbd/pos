import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCan } from '@/features/auth/use-auth'
import { translate } from '@/i18n/use-i18n'
import { api, toPaginated } from '@/lib/api/client'

export type MediaItem = {
  id: string
  url: string
  srcset: string
  width: number
  height: number
  alt: string | null
  /** B11: focal point in percent (`object-position`); null = centre. Optional for older fixtures. */
  focal?: MediaFocal | null
  /** B11: the picture an edited copy was made from. */
  edited_from_id?: string | null
  /** MF1: the folder it is filed in; null = no folder. Optional for older fixtures. */
  folder_id?: string | null
  original_name: string
  mime_type: string
  size: number
  created_at: string | null
}

export type MediaFocal = { x: number; y: number }

/** B11: `POST /media/{id}/edit` — see features/media/editor/geometry.ts for how the editor builds it. */
export type MediaEditInput = {
  crop?: { x: number; y: number; w: number; h: number }
  rotate: 0 | 90 | 180 | 270
  flip_h: boolean
  flip_v: boolean
  brightness: number
  contrast: number
  saturation: number
  focal_x?: number
  focal_y?: number
  mode: 'copy' | 'replace'
  confirm_replace?: boolean
}

export type MediaUsage = { in_use: boolean; places: string[] }

/** MF1: a folder of the library (one level). */
export type MediaFolder = { id: string; name: string; media_count: number }
export type MediaFolders = { folders: MediaFolder[]; unfiled: number; total: number }
/** MF1: list filter — a folder id, `none` (pictures in no folder) or undefined (all). */
export const NO_FOLDER = 'none'
export const MEDIA_FOLDER_NAME_MAX = 60
/** `POST /media/move` takes at most this many pictures at once. */
export const MEDIA_MOVE_MAX = 100

/** GIFs may be animated and are not edited. */
export const isEditable = (item: Pick<MediaItem, 'mime_type'>) => ['image/jpeg', 'image/png', 'image/webp'].includes(item.mime_type)

/** Accepted by the API: JPEG, PNG, WebP, GIF, AVIF (B22a: when the server can read it) up to 5 MB. */
export const MEDIA_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/avif'
export const MEDIA_MAX_BYTES = 5 * 1024 * 1024

/**
 * AC0: who may browse the library (the API's `media.read`): its managers and the editors that embed
 * the picture picker. Uploading, editing and deleting pictures stay with `media.manage`.
 */
export const MEDIA_READ_PERMISSIONS = ['media.manage', 'cms.manage', 'storefront.manage', 'online_catalog.manage']

export function useCanBrowseMedia(): boolean {
  const can = useCan()
  return MEDIA_READ_PERMISSIONS.some(can)
}

export const mediaKeys = {
  all: ['media'] as const,
  list: (params: MediaListParams) => ['media', 'list', params] as const,
  folders: ['media', 'folders'] as const,
}

type MediaListParams = { page: number; search?: string; per_page?: number; folder?: string }

export function useMediaQuery(params: MediaListParams) {
  const canBrowse = useCanBrowseMedia()
  return useQuery({
    queryKey: mediaKeys.list(params),
    queryFn: ({ signal }) => api.get<MediaItem[]>('/media', { signal, query: { ...params, sort: '-created_at' } }).then(toPaginated),
    placeholderData: (previous) => previous,
    enabled: canBrowse,
  })
}

/**
 * Media items by id (`GET /media?ids=`, max. 100) for showing what a setting points at.
 */
export function useMediaLookup(ids: string[]) {
  const canBrowse = useCanBrowseMedia()
  const unique = [...new Set(ids)].sort()
  const enabled = canBrowse && unique.length > 0
  const query = useQuery({
    queryKey: [...mediaKeys.all, 'lookup', unique] as const,
    queryFn: ({ signal }) => api.get<MediaItem[]>('/media', { signal, query: { ids: unique.join(','), per_page: 100 } }).then(toPaginated),
    enabled,
    staleTime: 60_000,
  })
  const byId = new Map((query.data?.items ?? []).map((m) => [m.id, m]))
  return { byId, isPending: enabled && query.isPending }
}

export function useUploadMediaMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ file, alt, folderId }: { file: File; alt?: string; folderId?: string }) => {
      const body = new FormData()
      body.append('file', file)
      if (alt) body.append('alt', alt)
      if (folderId) body.append('folder_id', folderId)
      return api.post<MediaItem>('/media', body).then((r) => r.data)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: mediaKeys.all }),
  })
}

export function useUpdateMediaAltMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, alt }: { id: string; alt: string | null }) => api.patch<MediaItem>(`/media/${id}`, { alt }).then((r) => r.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: mediaKeys.all }),
  })
}

/** B11: focal point only (no new file); `null` resets it to the centre. */
export function useUpdateMediaFocalMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, focal }: { id: string; focal: MediaFocal | null }) =>
      api.patch<MediaItem>(`/media/${id}`, { focal_x: focal?.x ?? null, focal_y: focal?.y ?? null }).then((r) => r.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: mediaKeys.all }),
  })
}

/** B11: where a picture is used (asked before "Replace the original"). */
export function useMediaUsageQuery(id: string, enabled: boolean) {
  return useQuery({
    queryKey: [...mediaKeys.all, 'usage', id] as const,
    queryFn: ({ signal }) => api.get<MediaUsage>(`/media/${id}/usage`, { signal }).then((r) => r.data),
    enabled,
  })
}

/** B11: saves an edit as a new copy (201) or over the original (200). */
export function useEditMediaMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: MediaEditInput }) => api.post<MediaItem>(`/media/${id}/edit`, input).then((r) => r.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: mediaKeys.all }),
  })
}

export function useDeleteMediaMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) => api.delete(`/media/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: mediaKeys.all }),
  })
}

/** MF1: the folders with their picture counts, plus the unfiled and total counts. */
export function useMediaFoldersQuery() {
  const canBrowse = useCanBrowseMedia()
  return useQuery({
    queryKey: mediaKeys.folders,
    queryFn: ({ signal }) =>
      api.get<MediaFolder[]>('/media/folders', { signal }).then((r): MediaFolders => {
        const meta = r.meta as { unfiled_count?: number; total_count?: number }
        return { folders: r.data, unfiled: meta.unfiled_count ?? 0, total: meta.total_count ?? 0 }
      }),
    enabled: canBrowse,
  })
}

export function useSaveMediaFolderMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, name }: { id?: string; name: string }) =>
      (id ? api.patch<MediaFolder>(`/media/folders/${id}`, { name }) : api.post<MediaFolder>('/media/folders', { name })).then((r) => r.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: mediaKeys.folders }),
  })
}

/** Its pictures stay in the library, in no folder. */
export function useDeleteMediaFolderMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) => api.delete(`/media/folders/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: mediaKeys.all }),
  })
}

/** `folderId` null takes the pictures out of every folder. */
export function useMoveMediaMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ ids, folderId }: { ids: string[]; folderId: string | null }) => api.post<{ moved: number }>('/media/move', { ids, folder_id: folderId }).then((r) => r.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: mediaKeys.all }),
  })
}

/** "1.2 MB", "340 KB" */
export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/** Client-side pre-check mirroring the API rules, so obviously wrong files never upload. */
export function rejectReason(file: File): string | null {
  if (!MEDIA_ACCEPT.split(',').includes(file.type)) return translate('media.reject.type', { name: file.name })
  if (file.size > MEDIA_MAX_BYTES) return translate('media.reject.size', { name: file.name })
  return null
}

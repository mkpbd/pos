import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, toPaginated } from '@/lib/api/client'
import { storefrontKeys, type Banner, type BannerInput, type LinkTargets } from '@/features/storefront/api'
import type { BuilderContent, BuilderData, BuilderMedia } from '@/storefront/builder/types'
import type { StorefrontBootstrap } from '@/storefront/types'
import type { ElementsMetadata, Problem } from './inspector'
import type { DocumentReview, DocumentSchedule } from './publishing-api'

/*
 * Admin API of the visual store builder (B1 engine + B2 additions): documents, draft saves,
 * publish / discard / versions, the element registry, and the canvas helpers (resolve and
 * canvas-context). Paths are under /storefront/builder; every call is organization-scoped.
 */

export type PublishedRef = { version_id: string; number: number; published_at: string | null }

/** B22b: `product_layout` — the product page designed in the builder (all products, or one category / product). U1: `app` — a page of the admin (`app:<page>`). */
export type DocumentKind = 'page' | 'header' | 'footer' | 'theme' | 'zone' | 'popup' | 'global' | 'product_layout' | 'app'

/** The CMS page a `cms:<uuid>` document designs (B4; title, slug and status stay in the Cms module). */
export type CmsPageRef = { id: string; title: string; slug: string; status: 'draft' | 'published'; template?: 'default' | 'faq' | 'contact' }

export type DocumentSummary = {
  id: string
  kind: DocumentKind
  key: string
  title: string
  schema_version: number
  draft_revision: number
  has_unpublished_changes: boolean
  draft_updated_at: string | null
  published: PublishedRef | null
  /** `/` for home, `/p/<slug>` for a landing page (B2), `/pages/<slug>` for a CMS page; null for the header, footer and zones (B4). */
  path?: string | null
  /** B4: the CMS page of a `cms:<uuid>` document; null otherwise. */
  cms_page?: CmsPageRef | null
  /** The store URL of the draft preview (`…?preview=draft`); null without a store domain (B2). B8b popups: `/?preview=draft&popup=<id>`. */
  preview_url?: string | null
  /** B8b popups: switched on (not versioned; PATCH `{active}`, `storefront.publish`). */
  active?: boolean
  /** B8b popups: where it stands on the store (the server's word; see popupStatus for the fallback). */
  status?: PopupStatus
  /** B8b popups: a little of the published (else draft) settings, for the list. */
  popup?: PopupSummary | null
  /** P1b: a zone document's zone (`product.after`, …); null for other documents. */
  zone?: string | null
  /** P1b: what a targeted zone version (B22b: product layout) is for; null for the version for all products and other documents. */
  target?: ZoneTarget | null
  /** B9 global sections: where the global may be used (`page`, `header` or `footer`); absent for other documents. */
  context?: 'page' | 'header' | 'footer' | null
  /** B14: a store page template's page (`shop`, `category`, …); absent / null for other documents. */
  template?: string | null
  /** B11: the planned publish (pending, or the last failed one); null / absent = none. */
  schedule?: DocumentSchedule | null
  /** B11: the latest approval request (pending or sent back); null / absent = none. */
  review?: DocumentReview | null
}

/** P1b: the category or product a zone version is for; `name` is null when that record is gone. */
export type ZoneTarget = { type: 'category' | 'product'; id: string; name: string | null }

/** P1b: the live product a product zone document is previewed on (GET /documents/{id}, product zones only). */
export type PreviewProduct = { id: string; slug: string; name: string; price: string | null; image_url: string | null }

/** B8b: a popup's state on the store. */
export type PopupStatus = 'draft' | 'live' | 'off' | 'scheduled' | 'expired'

/** B8b: what the start screen shows of a popup's settings. */
export type PopupSummary = {
  layout: 'modal' | 'slide_in' | 'bar_top' | 'bar_bottom' | 'fullscreen'
  trigger: 'on_load' | 'on_scroll' | 'on_exit'
  starts_at?: string | null
  ends_at?: string | null
}

/** B9: a document that shows a global section (GET /globals `used_in`, 409 GLOBAL_IN_USE `details.used_in`). */
export type GlobalUsage = { id: string; title: string; kind: DocumentKind; key: string }

export type DocumentDetail = DocumentSummary & {
  content: BuilderContent
  /** B9: globals only — where it is used (drafts and live versions); null for other documents. */
  global?: { usage_count: number; used_in: GlobalUsage[] } | null
  /** P1b: product zones only — the matching live product (null when none). B22b: product layouts too (the canvas's default preview product). */
  preview_product?: PreviewProduct | null
}

export type VersionSummary = {
  id: string
  number: number
  note: string | null
  published_at: string | null
  created_by: { id: string; name: string | null } | null
  created_at: string | null
}

/** GET /storefront/builder/elements and validation problems: the inspector's contract types (§4). */
export type { ElementsMetadata, Problem }

/** A B4 data element (countdown, discount, promo card, menu, FAQ list, contact form) as POST /builder/resolve takes it. */
export type ResolveDataElement = { id: string; type: string; props: Record<string, unknown>; translations: Record<string, Record<string, string>> }

/** A wrapped element as POST /builder/resolve takes it. */
export type ResolveElement = {
  id: string
  type: string
  title: string | null
  subtitle: string | null
  config: Record<string, unknown>
  items: { item_type: string; item_id: string }[]
  translations: Record<string, Record<string, string>>
}

export type ResolveResult = {
  /** Wrapped sections: the homepage section object; B4 data elements: their `data[id]`. */
  data: Record<string, BuilderData>
  media: Record<string, BuilderMedia>
  errors: Record<string, Problem[]>
}

export type CanvasContext = {
  bootstrap: StorefrontBootstrap
  store_url: string | null
  locales: string[]
}

const BASE = '/storefront/builder'
const doc = (id: string) => `${BASE}/documents/${encodeURIComponent(id)}`

export const builderAdminKeys = {
  all: ['store-builder'] as const,
  documents: ['store-builder', 'documents'] as const,
  document: (id: string) => ['store-builder', 'documents', id] as const,
  versions: (id: string) => ['store-builder', 'documents', id, 'versions'] as const,
  elements: ['store-builder', 'elements'] as const,
  canvasContext: ['store-builder', 'canvas-context'] as const,
}

/** The page path of a document (summaries from before B2 have no `path`); null for the header, footer and zones. */
export function documentPath(summary: Pick<DocumentSummary, 'key' | 'path'> & { kind?: DocumentKind; cms_page?: CmsPageRef | null }): string | null {
  if (summary.path) return summary.path
  if (summary.kind && summary.kind !== 'page') return null
  if (summary.key === 'home') return '/'
  if (summary.key.startsWith('landing:')) return `/p/${summary.key.slice('landing:'.length)}`
  if (summary.key.startsWith('cms:')) return summary.cms_page ? `/pages/${summary.cms_page.slug}` : null
  // B14: a store page design shows on many addresses (its category, brand, post …).
  if (summary.key.startsWith('template:')) return null
  return '/'
}

export function fetchDocuments({ signal }: { signal?: AbortSignal } = {}) {
  return api.get<DocumentSummary[]>(`${BASE}/documents`, { signal }).then((r) => r.data)
}

export function useDocumentsQuery(enabled = true) {
  return useQuery({ queryKey: builderAdminKeys.documents, queryFn: fetchDocuments, enabled })
}

/** A CMS page as the pages list shows it (B4). */
export type BuilderCmsPage = { id: string; title: string; slug: string; status: 'draft' | 'published'; template: 'default' | 'faq' | 'contact' | null }

/**
 * The store's CMS pages for the pages list (B4): GET /cms/pages (first 100, by title) for people
 * who manage content, else the page link targets (id, title, slug, status; no template).
 */
export function useCmsPagesQuery(canManageContent: boolean) {
  return useQuery({
    queryKey: ['store-builder', 'cms-pages', canManageContent] as const,
    queryFn: async ({ signal }): Promise<BuilderCmsPage[]> => {
      if (canManageContent) {
        const list = await api.get<{ id: string; title: string; slug: string; status: 'draft' | 'published'; template: 'default' | 'faq' | 'contact' }[]>('/cms/pages', { signal, query: { page: 1, per_page: 100, sort: 'title' } }).then(toPaginated)
        return list.items.map((p) => ({ id: p.id, title: p.title, slug: p.slug, status: p.status, template: p.template ?? null }))
      }
      const targets = await api.get<{ pages?: { id: string; title: string; slug: string; status: 'draft' | 'published' }[] }>('/storefront/link-targets', { signal }).then((r) => r.data)
      return (targets.pages ?? []).map((p) => ({ ...p, template: null }))
    },
  })
}

export function useDocumentQuery(id: string) {
  return useQuery({
    queryKey: builderAdminKeys.document(id),
    queryFn: ({ signal }) => api.get<DocumentDetail>(doc(id), { signal }).then((r) => r.data),
    // The editor owns the draft once loaded; a background refetch must not replace it.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

export function fetchDocument(id: string) {
  return api.get<DocumentDetail>(doc(id)).then((r) => r.data)
}

export function useElementsQuery() {
  return useQuery({
    queryKey: builderAdminKeys.elements,
    queryFn: ({ signal }) => api.get<ElementsMetadata>(`${BASE}/elements`, { signal }).then((r) => r.data),
    staleTime: Infinity,
  })
}

export function useCanvasContextQuery(enabled = true) {
  return useQuery({
    enabled,
    queryKey: builderAdminKeys.canvasContext,
    queryFn: ({ signal }) => api.get<CanvasContext>(`${BASE}/canvas-context`, { signal, query: { lang: 'en' } }).then((r) => r.data),
    staleTime: 5 * 60_000,
  })
}

/**
 * POST /storefront/builder/documents. B4: `from: cms` imports a CMS page (`cms:<uuid>` keys),
 * `from: current` starts the header / footer from today's default layout.
 */
export type CreateDocumentInput =
  | { kind: 'page'; key: string; title: string; from: 'blank' | 'homepage' | 'cms' }
  /**
   * P2a: a campaign page (`landing:<slug>`) made from a landing page template; `product_id` is the
   * product an order template sells (its product placeholders resolve to it).
   */
  | { kind: 'page'; key: `landing:${string}`; title: string; from: 'template'; template: string; product_id?: string }
  | { kind: 'header' | 'footer'; key: 'header' | 'footer'; title: string; from: 'blank' | 'current' }
  /** B14: a store page template (`template:shop`, …) from its starter or blank (409 DOCUMENT_EXISTS when it exists). */
  | { kind: 'page'; key: `template:${string}`; title: string; from: 'starter' | 'blank' }
  /** U1: the design of an admin page, from the page as it is now or empty (409 DOCUMENT_EXISTS when it exists). */
  | { kind: 'app'; key: `app:${string}`; title: string; from: 'starter' | 'blank' }
  | { kind: 'zone'; key: ZoneDocumentKey | TargetedZoneKey; title: string; from: 'blank' }
  /** B8b: the server makes the key (`popup:<uuid>`); `template` = a popup template's id (null = blank). */
  | { kind: 'popup'; key?: undefined; from?: undefined; title: string; template: string | null }
  /** B9: a global section (key `global:<uuid>` made by the server), empty or from a section of a draft. */
  | { kind: 'global'; key?: undefined; title: string; context: 'page' | 'header' | 'footer'; from: 'blank' }
  | { kind: 'global'; key?: undefined; title: string; context: 'page' | 'header' | 'footer'; from: 'section'; section: unknown }

/** P1b: the product page zones (each may have versions for a category or a product). */
export type ProductZoneKey = 'zone:product.below_price' | 'zone:product.after' | 'zone:product.bottom'

export type ZoneDocumentKey = 'zone:listing.top' | 'zone:listing.bottom' | ProductZoneKey

/** P1b: a product zone's version for one category or one product (lower-case uuid). */
export type TargetedZoneKey = `${ProductZoneKey}@${ZoneTarget['type']}:${string}`

/** P1b: create errors of a targeted zone version (besides 409 DOCUMENT_EXISTS). */
export const ZONE_ERRORS = { targetNotFound: 'ZONE_TARGET_NOT_FOUND', limit: 'ZONE_VERSION_LIMIT' } as const

/** P1b: at most this many targeted zone versions per organization (the server's ZONE_VERSION_LIMIT). */
export const ZONE_VERSION_LIMIT = 100

/** The store's categories in tree order (GET /storefront/link-targets; shares its cache with the menu editor). */
export type CategoryTarget = { id: string; name: string; url: string | null; parent_id?: string | null; depth?: number }

export function useCategoryTargetsQuery(enabled: boolean) {
  return useQuery({
    queryKey: storefrontKeys.linkTargets,
    queryFn: ({ signal }) => api.get<LinkTargets>('/storefront/link-targets', { signal }).then((r) => r.data),
    staleTime: 60_000,
    enabled,
    select: (targets): CategoryTarget[] => (targets.categories ?? []) as CategoryTarget[],
  })
}

/** B22b: a product page layout's key — for all products, or a version for one category / product (lower-case uuid). */
export type ProductLayoutKey = 'product_layout' | `product_layout@${ZoneTarget['type']}:${string}`

/**
 * B22b: POST /storefront/builder/product-layouts/start — creates the layout's draft from today's
 * product page (and the matching product zones' content); 409 DOCUMENT_EXISTS when it exists.
 */
export function useStartProductLayoutMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { key: ProductLayoutKey; target?: { type: ZoneTarget['type']; id: string } }) =>
      api.post<DocumentDetail>(`${BASE}/product-layouts/start`, input.target ? { target: input.target } : {}).then((r) => r.data),
    onSuccess: (created) => {
      queryClient.setQueryData(builderAdminKeys.document(created.id), created)
      void queryClient.invalidateQueries({ queryKey: builderAdminKeys.documents })
    },
  })
}

export function useCreateDocumentMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateDocumentInput) => api.post<DocumentDetail>(`${BASE}/documents`, input).then((r) => r.data),
    onSuccess: (created) => {
      queryClient.setQueryData(builderAdminKeys.document(created.id), created)
      void queryClient.invalidateQueries({ queryKey: builderAdminKeys.documents })
    },
  })
}

/** PB1: what a duplicated page left out (custom HTML without permission, parts a campaign page cannot hold). */
export type DuplicateResult = { document: DocumentSummary; dropped_elements: { type: string; count: number }[] }

/**
 * PB1: a new campaign page (`landing:<slug>`) from another page's draft — never published; the source is unchanged.
 * PB6: a popup is duplicated without a key (the server makes it); the copy is switched off.
 * PB7: a global section too (a new one for the same place).
 */
export function useDuplicateDocumentMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, title, key }: { id: string; title: string; key?: `landing:${string}` }) =>
      api.post<DuplicateResult>(`${doc(id)}/duplicate`, key ? { title, key } : { title }).then((r) => r.data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: builderAdminKeys.documents })
      // PB7: global-api's `globalKeys.list` (that module imports this one, so the key is spelled out).
      void queryClient.invalidateQueries({ queryKey: ['store-builder', 'globals'] })
    },
  })
}

export function useDeleteDocumentMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(doc(id)),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: builderAdminKeys.documents }),
  })
}

/** B8b: switches a popup on or off on the store (`storefront.publish`; on before the first publish → 422 POPUP_NOT_PUBLISHED). */
export function setPopupActive(id: string, active: boolean) {
  return api.patch<DocumentSummary>(doc(id), { active }).then((r) => r.data)
}

/** B8b: setPopupActive for the start screen (updates the documents list). */
export function useSetPopupActiveMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => setPopupActive(id, active),
    onSuccess: (updated, { id, active }) => {
      queryClient.setQueryData<DocumentSummary[]>(builderAdminKeys.documents, (list) => list?.map((d) => (d.id === id ? { ...d, ...(updated ?? {}), active: updated?.active ?? active } : d)))
      void queryClient.invalidateQueries({ queryKey: builderAdminKeys.documents })
    },
  })
}

export function renameDocument(id: string, title: string) {
  return api.patch<DocumentSummary>(doc(id), { title }).then((r) => r.data)
}

export function saveDraft(id: string, revision: number, content: BuilderContent, signal?: AbortSignal) {
  return api.put<DocumentDetail>(`${doc(id)}/draft`, { revision, content }, { signal }).then((r) => r.data)
}

/** B11: `cancelSchedule` (sent only when given) also cancels a pending planned publish; false keeps it. */
export function publishDocument(id: string, note: string | null, options: { cancelSchedule?: boolean } = {}) {
  const body: Record<string, unknown> = note ? { note } : {}
  if (options.cancelSchedule !== undefined) body.cancel_schedule = options.cancelSchedule
  return api.post<DocumentDetail>(`${doc(id)}/publish`, body).then((r) => r.data)
}

export function discardDraft(id: string) {
  return api.post<DocumentDetail>(`${doc(id)}/discard`).then((r) => r.data)
}

export function restoreVersion(id: string, versionId: string) {
  return api.post<DocumentDetail>(`${doc(id)}/versions/${encodeURIComponent(versionId)}/restore`).then((r) => r.data)
}

/** Data for unsaved wrapped elements and media ids (the canvas); invalid elements come back in `errors`. */
export async function resolvePreview(input: { elements: (ResolveElement | ResolveDataElement)[]; media_ids: string[]; locale?: string }, signal?: AbortSignal): Promise<ResolveResult> {
  const body = (await api.post<Partial<ResolveResult>>(`${BASE}/resolve`, input, { signal })).data ?? {}
  return { data: body.data ?? {}, media: body.media ?? {}, errors: body.errors ?? {} }
}

/** POST …/documents/{id}/banners/{banner}: `replaced` is set when the server copied the banner (anything else shows it). */
export type PageBannerEdit = { banner: Banner; replaced: { old_id: string; new_id: string } | null }

/**
 * Edits a banner of this page copy-on-write: in place when only this draft shows it, else the
 * server creates a copy (the live store keeps the original until the draft is published).
 */
export function editPageBanner(documentId: string, bannerId: string, input: Partial<BannerInput>) {
  return api.post<PageBannerEdit>(`${doc(documentId)}/banners/${encodeURIComponent(bannerId)}`, input).then((r) => r.data)
}

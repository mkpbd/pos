import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { storefrontKeys } from '@/features/storefront/api'
import { api } from '@/lib/api/client'
import { downloadFile } from '@/lib/api/download'
import type { DemoStore } from '@/storefront/demos/api'
import { DEMO_PRESETS, type DemoPreset } from '@/storefront/demos/presets'
import type { DocumentContext, Section } from '@/storefront/builder/types'
import { builderAdminKeys, type DocumentSummary } from '../api'

/*
 * Builder templates and "start from a demo look" (B5, plan §6/§7): the template library (built-in
 * section, page and site templates plus the organization's own saved sections), turning one into
 * concrete nodes for this store (`instantiate`), saving / deleting own templates, applying a demo
 * look to drafts and publishing several drafts at once.
 */

/** B8b: `popup` templates are applied as a new popup document (POST /documents `{kind: popup, template}`). */
export type TemplateScope = 'section' | 'page' | 'site' | 'popup'
/** The demo looks with built-in templates (site, page and section); `default` has none. */
export const TEMPLATE_PRESETS = DEMO_PRESETS
export type TemplatePreset = DemoPreset

export function isTemplatePreset(value: string | null | undefined): value is TemplatePreset {
  return (TEMPLATE_PRESETS as readonly (string | null | undefined)[]).includes(value)
}

/** The looks "start from a demo look" accepts (B7): the demo presets and the store's original look (`default`). */
export const SITE_PRESETS = [...TEMPLATE_PRESETS, 'default'] as const
export type SitePreset = (typeof SITE_PRESETS)[number]

export function isSitePreset(value: string | null | undefined): value is SitePreset {
  return (SITE_PRESETS as readonly (string | null | undefined)[]).includes(value)
}

/** GET /storefront/builder/templates: one entry (no content). */
export type BuilderTemplate = {
  id: string
  scope: TemplateScope
  /** A site template may also be the original look (`default`, B7). */
  preset: TemplatePreset | 'default' | null
  category: string | null
  name: string
  description: string | null
  thumbnail_url: string | null
  /** B7: a tall picture of the look's whole home page (site templates; null when there is none yet). */
  preview_url?: string | null
  allowed_in: DocumentContext[]
  /** What the template needs from the store (banners, menus, promotions, blog, products; P2a: `product` = one product chosen when it is applied). */
  requires?: string[]
  source: 'builtin' | 'mine'
  created_at?: string | null
}

/** What applying a template added to the store: new media library images, new and reused banners. */
export type TemplateImports = { media?: number; banners?: number; banners_reused?: number }

/** POST /storefront/builder/templates/{id}/instantiate: fresh nodes valid in the context. */
/** B24b: a link of the template to a page, category, brand or product the store doesn't have, now pointing to `to` (the shop). */
export type RepointedLink = { url: string; to: string; count: number }

export type InstantiateResult = { nodes: Section[]; imported?: TemplateImports; repointed_links?: RepointedLink[] }

/** B23c: a section, or a whole page's sections as a page template (`scope: page`). */
export type SaveTemplateInput =
  | { name: string; description: string | null; scope: 'section'; context: DocumentContext; section: Section }
  | { name: string; description: string | null; scope: 'page'; context: DocumentContext; sections: Section[] }

/** B23c: PATCH an own template (`category`: `saved` or a built-in category). */
export type TemplateDetails = { name?: string; description?: string | null; category?: string }

/** B23c: PUT an own template's content (a section template takes a section, a page template a page). */
export type TemplateContentInput = { context: DocumentContext; section: Section } | { context: DocumentContext; sections: Section[] }

/** B23c: POST /templates/import — what came in and what this store could not take. */
export type TemplateImportReport = {
  templates: BuilderTemplate[]
  mapped: Record<string, number>
  missing: { type: string; name: string }[]
  dropped_elements: { type: string; count: number }[]
  skipped: string[]
}

export type DemoParts = { theme: boolean; home: boolean; header: boolean; footer: boolean; listing_top: boolean }

/** POST /storefront/builder/start-from-demo/{preset}: the drafts it wrote (an array, or `{documents, theme?}`). */
export type StartFromDemoResult = { documents: DocumentSummary[]; theme: { preview_url?: string | null } | null; imported?: TemplateImports }

const BASE = '/storefront/builder'

export const templateKeys = {
  all: ['store-builder', 'templates'] as const,
  list: (filters: { scope?: TemplateScope; context?: DocumentContext }) => ['store-builder', 'templates', filters] as const,
}

function listTemplates(filters: { scope?: TemplateScope; context?: DocumentContext }, signal?: AbortSignal) {
  const query: Record<string, string> = {}
  if (filters.scope) query.scope = filters.scope
  if (filters.context) query.context = filters.context
  return api.get<BuilderTemplate[]>(`${BASE}/templates`, { signal, query }).then((r) => r.data ?? [])
}

/** The templates usable in a document of this context (sections and pages; site templates are for "start from a demo look"). */
export function useTemplatesQuery(context: DocumentContext, enabled = true) {
  return useQuery({
    queryKey: templateKeys.list({ context }),
    queryFn: ({ signal }) => listTemplates({ context }, signal),
    enabled,
    staleTime: 60_000,
  })
}

/** The site templates (one per demo look). */
export function useSiteTemplatesQuery(enabled = true) {
  return useQuery({
    queryKey: templateKeys.list({ scope: 'site' }),
    queryFn: ({ signal }) => listTemplates({ scope: 'site' }, signal),
    enabled,
    staleTime: 5 * 60_000,
  })
}

/** B8b: the popup templates (newsletter, exit offer, free-delivery bar, cookie notice, …). */
export function usePopupTemplatesQuery(enabled = true) {
  return useQuery({
    queryKey: templateKeys.list({ scope: 'popup' }),
    queryFn: ({ signal }) => listTemplates({ scope: 'popup' }, signal),
    enabled,
    staleTime: 5 * 60_000,
  })
}

/**
 * P2a: the landing page templates (whole campaign pages: one-product order page, Eid / sale, new
 * arrival, lead form), applied as a new `landing:<slug>` page.
 */
export function isLandingTemplate(template: Pick<BuilderTemplate, 'id' | 'scope' | 'category'> & { source?: BuilderTemplate['source'] }): boolean {
  // B23c: an own page template may be filed under any category, but only built-ins make campaign pages.
  if (template.source === 'mine') return false
  // B17: festival landing pages (`festival-<key>-landing`, category `festival`) are campaign pages too.
  return template.scope === 'page' && (template.category === 'landing' || template.id.startsWith('landing-') || template.category === 'festival' || template.id.startsWith('festival-'))
}

/** P2a: an order template sells one product, chosen when the page is made. */
export function templateNeedsProduct(template: Pick<BuilderTemplate, 'requires'>): boolean {
  return (template.requires ?? []).includes('product')
}

export function useLandingTemplatesQuery(enabled = true) {
  return useQuery({
    queryKey: templateKeys.list({ scope: 'page' }),
    queryFn: ({ signal }) => listTemplates({ scope: 'page' }, signal),
    enabled,
    staleTime: 5 * 60_000,
    select: (list) => list.filter(isLandingTemplate),
  })
}

export function instantiateTemplate(id: string, context: DocumentContext): Promise<InstantiateResult> {
  return api.post<InstantiateResult>(`${BASE}/templates/${encodeURIComponent(id)}/instantiate`, { context }).then((r) => ({ ...r.data, nodes: r.data?.nodes ?? [] }))
}

export function useSaveTemplateMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: SaveTemplateInput) => api.post<BuilderTemplate>(`${BASE}/templates`, input).then((r) => r.data),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: templateKeys.all }),
  })
}

export function useDeleteTemplateMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`${BASE}/templates/${encodeURIComponent(id)}`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: templateKeys.all }),
  })
}

/** B23c: rename / describe / file an own template under a category. */
export function useUpdateTemplateMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, details }: { id: string; details: TemplateDetails }) => api.patch<BuilderTemplate>(`${BASE}/templates/${encodeURIComponent(id)}`, details).then((r) => r.data),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: templateKeys.all }),
  })
}

/** B23c: "Replace with selected section" (or with this page, for a page template). */
export function useReplaceTemplateMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, content }: { id: string; content: TemplateContentInput }) => api.put<BuilderTemplate>(`${BASE}/templates/${encodeURIComponent(id)}/content`, content).then((r) => r.data),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: templateKeys.all }),
  })
}

/** B23c: a copy of an own template ("<name> (copy)"). */
export function useDuplicateTemplateMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.post<BuilderTemplate>(`${BASE}/templates/${encodeURIComponent(id)}/duplicate`).then((r) => r.data),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: templateKeys.all }),
  })
}

/** B23c: own templates as a `.json` file for another store (the browser saves it); resolves with the file name. */
export function exportTemplates(ids: string[]): Promise<string> {
  return downloadFile(`${BASE}/templates/export`, { method: 'POST', body: { ids }, fallbackFilename: 'my-templates.json' }).then((file) => file.filename)
}

/** B23c: a templates file from another store into Mine (pictures, products … matched or left out). */
export function useImportTemplatesMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (file: File) => {
      const body = new FormData()
      body.append('file', file)
      return api.post<TemplateImportReport>(`${BASE}/templates/import`, body).then((r) => r.data)
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: templateKeys.all }),
  })
}

function normalizeStart(data: unknown): StartFromDemoResult {
  if (Array.isArray(data)) return { documents: data as DocumentSummary[], theme: null }
  const body = (data ?? {}) as Partial<StartFromDemoResult>
  return { documents: body.documents ?? [], theme: body.theme ?? null, imported: body.imported }
}

/** Applies a demo look to drafts only; the theme draft and the documents list are refreshed. */
export function useStartFromDemoMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ preset, include }: { preset: SitePreset; include: DemoParts }) =>
      api.post<unknown>(`${BASE}/start-from-demo/${encodeURIComponent(preset)}`, { include }).then((r) => normalizeStart(r.data)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: builderAdminKeys.documents })
      void queryClient.invalidateQueries({ queryKey: storefrontKeys.themeDraft })
    },
  })
}

/**
 * The demo stores this server offers (GET /api/v1/demo-stores, B7), for "See live demo". The
 * endpoint answers 404 when the demo gallery is off (production): then, or on any error, none.
 */
export function useLiveDemosQuery(enabled = true) {
  return useQuery({
    queryKey: ['store-builder', 'demo-stores'] as const,
    queryFn: ({ signal }) =>
      api
        .get<DemoStore[]>('/demo-stores', { signal })
        .then((r) => (Array.isArray(r.data) ? r.data : []))
        .catch(() => [] as DemoStore[]),
    enabled,
    staleTime: 5 * 60_000,
  })
}

/** Publishes the listed drafts (and the theme draft) in one go (`storefront.publish`). */
export function usePublishAllMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { documents: string[]; theme: boolean; note?: string }) => api.post<unknown>(`${BASE}/publish-all`, input).then((r) => r.data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: builderAdminKeys.all })
      void queryClient.invalidateQueries({ queryKey: storefrontKeys.themeDraft })
    },
  })
}

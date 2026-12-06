import { useQuery } from '@tanstack/react-query'
import { builderAdminKeys, fetchDocuments, type DocumentKind, type DocumentSummary } from '../api'
import { useGlobalsQuery, type GlobalSummary } from '../global-api'

/*
 * B24b "Publish everything this page needs": what else has unpublished changes that the page
 * shows — the colours & fonts (theme draft), the header and footer (their builder drafts, once
 * they are live) and the global sections the page uses. The publish dialog lists them as ticked
 * boxes; the ticked ones are published one by one before the page (publishInOrder), each with
 * its own existing endpoint, so each keeps its own rules (permission, edit lock, audit).
 */

export type DependencyKind = 'theme' | 'header' | 'footer' | 'global'

export type PublishDependency = {
  /** `theme`, else the document's id. */
  id: string
  kind: DependencyKind
  /** A global section's title (null for the others). */
  title: string | null
  /** Not live yet (a global section published for the first time). */
  firstTime: boolean
  /**
   * Why it cannot go live from here: `review` — it waits for approval (B11: approve it in
   * Reviews); `planned` — a publish later is pending for it (publishing now could be undone
   * by the plan). Null: it can.
   */
  blocked: 'review' | 'planned' | null
}

export const THEME_DEPENDENCY = 'theme'

/** The order they go live in: site-wide looks first, the parts around the page, then the sections in it; the page last. */
const ORDER: Record<DependencyKind, number> = { theme: 0, header: 1, footer: 2, global: 3 }

/** Documents the store draws inside its header and footer (pages of every sort and product page layouts). */
const AROUND = new Set<DocumentKind>(['page', 'product_layout'])

const blockedOf = (doc: Pick<DocumentSummary, 'review' | 'schedule'>): PublishDependency['blocked'] =>
  doc.review?.status === 'pending' ? 'review' : doc.schedule?.status === 'pending' ? 'planned' : null

export function publishDependencies(input: {
  kind: DocumentKind
  /** The theme draft: changed since it went live, and a planned publish pending (null: unknown). */
  theme: { changed: boolean; planned: boolean } | null
  documents: readonly DocumentSummary[] | undefined
  globals: readonly GlobalSummary[] | undefined
  /** The global sections this draft uses. */
  referenced: readonly string[]
}): PublishDependency[] {
  const items: PublishDependency[] = []
  if (input.theme?.changed) items.push({ id: THEME_DEPENDENCY, kind: 'theme', title: null, firstTime: false, blocked: input.theme.planned ? 'planned' : null })
  if (AROUND.has(input.kind)) {
    for (const doc of input.documents ?? []) {
      // Only a header / footer that is live already: publishing one for the first time swaps the theme's for it — done on its own.
      if ((doc.kind === 'header' || doc.kind === 'footer') && doc.published && doc.has_unpublished_changes) {
        items.push({ id: doc.id, kind: doc.kind, title: null, firstTime: false, blocked: blockedOf(doc) })
      }
    }
  }
  if (input.kind !== 'global') {
    for (const global of input.globals ?? []) {
      if (input.referenced.includes(global.id) && global.has_unpublished_changes) {
        items.push({ id: global.id, kind: 'global', title: global.title, firstTime: !global.published, blocked: blockedOf(global) })
      }
    }
  }
  return sortDependencies(items)
}

export function sortDependencies<T extends Pick<PublishDependency, 'kind'>>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => ORDER[a.kind] - ORDER[b.kind])
}

/** The dependencies of the open publish dialog (lists fetched only while it is open). */
export function usePublishDependencies(input: {
  open: boolean
  kind: DocumentKind
  theme: { changed: boolean; planned: boolean } | null
  referenced: readonly string[]
}): PublishDependency[] {
  const around = input.open && AROUND.has(input.kind)
  const documents = useQuery({ queryKey: builderAdminKeys.documents, queryFn: ({ signal }) => fetchDocuments({ signal }), enabled: around })
  const globals = useGlobalsQuery(input.open && input.referenced.length > 0)
  if (!input.open) return []
  return publishDependencies({ kind: input.kind, theme: input.theme, documents: around ? documents.data : undefined, globals: globals.data, referenced: input.referenced })
}

/** The list to show after a run: what was published stays listed (with its result) though it has no changes any more. */
export function withRun(current: readonly PublishDependency[], ran: readonly PublishDependency[]): PublishDependency[] {
  return sortDependencies([...ran, ...current.filter((item) => !ran.some((r) => r.id === item.id))])
}

export type DependencyStatus = 'busy' | 'done' | 'failed'

/**
 * Publishes the chosen dependencies one at a time in ORDER and stops at the first that fails
 * (what went live before it stays live: each is a whole, consistent part of the store).
 */
export async function publishInOrder(
  items: readonly PublishDependency[],
  publishOne: (item: PublishDependency) => Promise<void>,
  onStatus: (id: string, status: DependencyStatus) => void,
): Promise<{ ok: true } | { ok: false; failed: PublishDependency; error: unknown }> {
  for (const item of sortDependencies(items)) {
    onStatus(item.id, 'busy')
    try {
      await publishOne(item)
    } catch (error) {
      onStatus(item.id, 'failed')
      return { ok: false, failed: item, error }
    }
    onStatus(item.id, 'done')
  }
  return { ok: true }
}

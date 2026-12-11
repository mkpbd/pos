import { useQuery } from '@tanstack/react-query'
import { useCan } from '@/features/auth/use-auth'
import { builderAdminKeys, fetchDocuments, type DocumentSummary } from '@/features/store-builder/api'

/*
 * RP CP3: the page-builder designs of content pages (builder documents `cms:<page id>`, B4), for
 * people who may use the builder (storefront.manage, the editor's route guard).
 */

const CMS_PREFIX = 'cms:'

/** The page-builder designs of content pages by page id; `ready` once the list has loaded. */
export function usePageDesigns() {
  const canDesign = useCan()('storefront.manage')
  const documents = useQuery({ queryKey: builderAdminKeys.documents, queryFn: fetchDocuments, enabled: canDesign })
  const byPage = new Map<string, DocumentSummary>()
  for (const doc of documents.data ?? []) {
    if (doc.key.startsWith(CMS_PREFIX)) byPage.set(doc.key.slice(CMS_PREFIX.length), doc)
  }
  return { canDesign, ready: canDesign && documents.isSuccess, designOf: (pageId: string) => byPage.get(pageId) }
}

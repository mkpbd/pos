import { useNavigate } from 'react-router'
import { errorMessage } from '@/i18n/api-errors'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/lib/api/client'
import { builderAdminKeys, fetchDocuments, useCreateDocumentMutation, useStartProductLayoutMutation, ZONE_ERRORS, ZONE_VERSION_LIMIT, type CreateDocumentInput, type ZoneTarget } from '../api'
import { productLayoutKey } from '../document-kind'
import { useScreenText } from './screen-language'

/**
 * Creates a document and opens the editor; a document that already exists refreshes the list (B4).
 * P1b: a zone version over the limit, or for a category / product that is gone, says so plainly.
 * B22b: `startLayout` starts a product page layout from today's product page (same answers).
 */
export function useStartDocument() {
  const { t } = useScreenText()
  const create = useCreateDocumentMutation()
  const layout = useStartProductLayoutMutation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const refresh = () => void queryClient.invalidateQueries({ queryKey: builderAdminKeys.documents })
  const handlers = {
    onSuccess: (created: { id: string }) => void navigate(`/storefront/builder/${created.id}`),
    onError: (error: Error) => {
      const code = error instanceof ApiError ? error.code : null
      if (code === 'DOCUMENT_EXISTS') {
        toast.info(t('start.elsewhere'))
        refresh()
      } else if (code === ZONE_ERRORS.limit) {
        const limit = error instanceof ApiError && typeof error.details.limit === 'number' ? error.details.limit : ZONE_VERSION_LIMIT
        toast.error(t('productZones.limit', { limit }))
        refresh()
      } else if (code === ZONE_ERRORS.targetNotFound) {
        toast.error(t('productZones.targetMissing'))
        refresh()
      } else toast.error(errorMessage(error))
    },
  }
  const start = (input: CreateDocumentInput) => create.mutate(input, handlers)
  // B22b: a layout that exists already (409 DOCUMENT_EXISTS) opens its draft.
  const startLayout = (target: { type: ZoneTarget['type']; id: string } | null) => {
    const key = productLayoutKey(target)
    layout.mutate(
      { key, ...(target ? { target } : {}) },
      {
        ...handlers,
        onError: (error) => {
          if (!(error instanceof ApiError) || error.code !== 'DOCUMENT_EXISTS') return handlers.onError(error)
          void queryClient.fetchQuery({ queryKey: builderAdminKeys.documents, queryFn: fetchDocuments, staleTime: 0 }).then(
            (list) => {
              const existing = list.find((d) => d.key === key)
              if (existing) void navigate(`/storefront/builder/${existing.id}`)
              else handlers.onError(error)
            },
            () => handlers.onError(error),
          )
        },
      },
    )
  }
  const pendingKey = create.isPending ? create.variables?.key : layout.isPending ? layout.variables?.key : undefined
  const pending = create.isPending || layout.isPending
  return { start, startLayout, pendingKey, pending }
}

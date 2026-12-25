import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { useCreateDocumentMutation } from '@/features/store-builder/api'
import { errorMessage } from '@/i18n/api-errors'
import { ApiError } from '@/lib/api/client'
import { appDesignKeys, fetchAppDesigns } from './api'

const entryOf = async (page: string) => (await fetchAppDesigns()).find((entry) => entry.page === page)

/**
 * U1: opens a page's design in the page builder. The first time it is made from the page as it
 * is today (the server's starting design); one made meanwhile, here or by someone else, is opened.
 */
export function useDesignPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const create = useCreateDocumentMutation()
  return useMutation({
    mutationFn: async (page: string) => {
      const entry = await entryOf(page)
      if (entry?.document) return entry.document
      try {
        return await create.mutateAsync({ kind: 'app', key: `app:${page}`, title: entry?.title ?? page, from: 'starter' })
      } catch (error) {
        const made = error instanceof ApiError && error.code === 'DOCUMENT_EXISTS' ? (await entryOf(page))?.document : null
        if (made) return made
        throw error
      }
    },
    onSuccess: (document) => {
      void queryClient.invalidateQueries({ queryKey: appDesignKeys.list })
      void navigate(`/storefront/builder/${document.id}`)
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

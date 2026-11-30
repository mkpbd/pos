import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/lib/api/client'
import { downloadFile } from '@/lib/api/download'

/** Orders per pick list at most (as the server). */
export const PICK_LIST_MAX = 100

/**
 * SC7: one pick list for several web orders (confirmed / processing, one fulfilment store), as a PDF;
 * optionally moves the confirmed ones to processing (the server's status transition).
 */
export function usePickListMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ orderIds, markProcessing }: { orderIds: string[]; markProcessing: boolean }) =>
      downloadFile('/orders/pick-list', {
        method: 'POST',
        body: { order_ids: orderIds, mark_processing: markProcessing },
        query: { format: 'pdf' },
        fallbackFilename: 'pick-list.pdf',
      }),
    onSuccess: (_file, { markProcessing }) => {
      if (markProcessing) void queryClient.invalidateQueries({ queryKey: ['web-orders'] })
    },
  })
}

/** What a refused pick list names (order numbers, or "number: reason"), wherever the server lists them. */
export function pickListProblems(error: unknown): string[] {
  if (!(error instanceof ApiError)) return []
  const out: string[] = []
  const collect = (value: unknown) => {
    if (typeof value === 'string') out.push(value)
    else if (Array.isArray(value)) value.forEach(collect)
    else if (value && typeof value === 'object') {
      const o = value as Record<string, unknown>
      const why = o.reason ?? o.message ?? o.status
      if (typeof o.number === 'string') out.push(typeof why === 'string' ? `${o.number}: ${why}` : o.number)
      else Object.values(o).forEach(collect)
    }
  }
  collect(error.details)
  return [...new Set(out)].filter((s) => s !== error.message)
}

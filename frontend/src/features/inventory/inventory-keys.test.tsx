import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useCompleteTransferMutation, useDispatchTransferMutation, usePostAdjustmentMutation, useRequestTransferMutation } from '@/features/inventory/api'
import { usePostAssemblyMutation } from '@/features/inventory/assembly-api'
import { useStocktakeActionMutation } from '@/features/inventory/stocktake-api'
import { createTestQueryClient, fail, mockApi, ok } from '@/test/utils'

/** Module audit 4 (docs/audit/modules/inventory-audit.md): IN-01 – IN-04 — one Idempotency-Key per logical submit. */

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={createTestQueryClient()}>{children}</QueryClientProvider>

type Hook = () => { mutateAsync: (variables: never) => Promise<unknown> }
const cases: [string, string, Hook, unknown][] = [
  ['adjustment', 'POST /inventory/adjustments', usePostAdjustmentMutation as Hook, { store_id: 's-1', reason: 'correction', lines: [] }],
  ['transfer', 'POST /inventory/transfers', useDispatchTransferMutation as Hook, { from_store_id: 's-1', to_store_id: 's-2', lines: [] }],
  ['transfer request', 'POST /inventory/transfers/requests', useRequestTransferMutation as Hook, { from_store_id: 's-1', to_store_id: 's-2', lines: [] }],
  ['transfer receive', 'POST /inventory/transfers/t-1/receive', useCompleteTransferMutation as Hook, { id: 't-1', action: 'receive' }],
  ['assembly', 'POST /inventory/assemblies', usePostAssemblyMutation as Hook, { store_id: 's-1', kind: 'assemble', kit_variant_id: 'v-1', quantity: '1' }],
  ['stocktake post', 'POST /inventory/stocktakes/st-1/post', useStocktakeActionMutation as Hook, { id: 'st-1', action: 'post' }],
]

describe('Inventory writes send an Idempotency-Key (IN-01 – IN-04)', () => {
  it.each(cases)('%s: a retry after a server error reuses the key; the next submit gets a new one', async (_name, route, useHook, variables) => {
    const keys: (string | null)[] = []
    mockApi({
      [route]: (init) => {
        keys.push(new Headers(init.headers).get('Idempotency-Key'))
        return keys.length === 1 ? fail(503, 'SERVICE_UNAVAILABLE', 'Try again.') : ok({ id: 'x-1', number: 'X-000001' })
      },
    })
    const { result } = renderHook(() => useHook(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync(variables as never).catch(() => undefined)
    })
    await act(async () => {
      await result.current.mutateAsync(variables as never)
    })
    await act(async () => {
      await result.current.mutateAsync(variables as never)
    })

    expect(keys).toHaveLength(3)
    expect(keys[0]).toMatch(/^[\w-]{8,}$/)
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).not.toBe(keys[0])
  })
})

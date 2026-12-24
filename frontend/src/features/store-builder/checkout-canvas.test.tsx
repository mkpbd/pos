import { renderHook, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { createTestQueryClient, mockApi, ok } from '@/test/utils'
import { useCanvasBootstrap } from './checkout-canvas'

/* CF3: the checkout design's canvas gets the store's checkout field settings in its bootstrap. */

const settings = {
  is_enabled: true,
  checkout_email: 'hidden',
  checkout_phone_verification: 'off',
  checkout_division: 'required',
  checkout_postcode: 'hidden',
  checkout_area: 'list',
  checkout_notes: 'hidden',
  checkout_field_labels: { name: { en: 'Your name' } },
  checkout_custom_fields: [{ key: 'cf_gift', label: 'Gift message', label_bn: null, type: 'text', required: false, options: [] }],
}

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={createTestQueryClient()}>{children}</QueryClientProvider>

describe('useCanvasBootstrap', () => {
  it('adds the store’s checkout fields to a checkout design’s bootstrap', async () => {
    mockApi({ 'GET /storefront/settings': ok(settings) })
    const bootstrap = bootstrapFixture()
    const { result } = renderHook(() => useCanvasBootstrap(bootstrap, 'checkout'), { wrapper })
    await waitFor(() => expect(result.current).not.toBe(bootstrap))
    expect(result.current.checkout).toEqual({
      email: 'hidden',
      phone_verification: 'off',
      division: 'required',
      postcode: 'hidden',
      area: 'list',
      notes: 'hidden',
      field_labels: { name: { en: 'Your name' } },
      custom_fields: [{ key: 'cf_gift', label: 'Gift message', label_bn: null, type: 'text', required: false, options: [] }],
    })
    expect(result.current.store).toBe(bootstrap.store)
  })

  it('leaves other designs’ bootstrap alone and asks for nothing', () => {
    const fetchMock = mockApi({})
    const bootstrap = bootstrapFixture()
    const { result } = renderHook(() => useCanvasBootstrap(bootstrap, 'cart'), { wrapper })
    expect(result.current).toBe(bootstrap)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { envelope, type CanvasMessage } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { detail } from './test-helpers'

/*
 * R14 (G22): the command box's code loads while the editor is idle, so the first open shows it at
 * once. Its own file: the loaded code is kept per module, and another test opening the box first
 * would load it anyway.
 */

function mockEditor() {
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish'] })),
    'GET /storefront/builder/documents/doc-1': ok(detail(cloneSample(), 3)),
    'GET /storefront/builder/documents': ok([]),
    'GET /storefront/builder/globals': ok([]),
    'GET /storefront/builder/templates': ok([]),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({ bootstrap: bootstrapFixture(), store_url: 'https://shop.test', locales: ['en'] }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
    'GET /storefront/fonts': ok({ fonts: [], limit: 4, max_bytes: 512000 }),
  })
}

afterEach(() => {
  cleanup() // unmount (the editor cancels its idle task) before the stubs go
  vi.unstubAllGlobals()
})

describe('R14 command box ready at once', () => {
  it('fetches the command box while the editor is idle; the first Ctrl+K shows it straight away', async () => {
    const idle: (() => void)[] = []
    vi.stubGlobal('requestIdleCallback', (task: () => void) => idle.push(task))
    vi.stubGlobal('cancelIdleCallback', () => {})
    mockEditor()
    renderRoutes(routes, '/storefront/builder/doc-1')
    const frame = (await screen.findByTitle(/Page canvas/)) as HTMLIFrameElement
    const fromCanvas = (data: CanvasMessage) =>
      act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: frame.contentWindow })))
    fromCanvas({ type: 'ready' })
    expect(idle.length).toBeGreaterThan(0)
    act(() => idle.forEach((task) => task()))
    await act(() => vi.dynamicImportSettled())

    act(() => void fireEvent.keyDown(window, { key: 'k', ctrlKey: true }))
    // No waiting: the box is there in the same render as the key.
    expect(screen.getByTestId('command-box')).toBeInTheDocument()
  })
})

import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { detail, seedFullMode } from '../test-helpers'

type Listener = () => void

/** A controllable matchMedia: `width` decides `(max-width: 767.98px)`. */
function fakeScreen(initialWidth: number) {
  let width = initialWidth
  const listeners = new Set<Listener>()
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      const max = /max-width:\s*([\d.]+)px/.exec(query)
      return max ? width <= Number(max[1]) : false
    },
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: (_: string, l: Listener) => listeners.add(l),
    removeEventListener: (_: string, l: Listener) => listeners.delete(l),
    dispatchEvent: () => false,
  }))
  return {
    resize(next: number) {
      width = next
      act(() => listeners.forEach((l) => l()))
    },
  }
}

const builder = () => {
  const me = makeCurrentUser()
  return { ...me, permissions: [...me.permissions, 'storefront.view', 'storefront.manage'] }
}

function mockEditor() {
  return mockApi({
    'GET /auth/me': ok(builder()),
    'GET /storefront/builder/documents/doc-1': ok(detail(cloneSample(), 3)),
    'GET /storefront/builder/documents': ok([]),
    'GET /storefront/builder/globals': ok([]),
    'GET /storefront/builder/templates': ok([]),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({ bootstrap: bootstrapFixture(), store_url: 'https://shop.test', locales: ['en'] }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    'GET /storefront/banners': ok([]),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
    'GET /storefront/fonts': ok({ fonts: [], limit: 4, max_bytes: 512000 }),
  })
}

const original = window.matchMedia
afterEach(() => {
  window.matchMedia = original
})

describe('Page builder on a phone (B24d)', () => {
  it('opens the quick editor below 768 px', async () => {
    fakeScreen(375)
    mockEditor()
    renderRoutes(routes, '/storefront/builder/doc-1')
    expect(await screen.findByTestId('quick-editor', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.queryByRole('banner', { name: 'Editor toolbar' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Back to pages' })).toHaveAttribute('href', '/storefront/pages')
  })

  it('opens the full editor at 768 px and wider', async () => {
    seedFullMode()
    fakeScreen(1024)
    mockEditor()
    renderRoutes(routes, '/storefront/builder/doc-1')
    expect(await screen.findByRole('banner', { name: 'Editor toolbar' }, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.queryByTestId('quick-editor')).toBeNull()
  })

  it('keeps the quick editor when the screen turns; "Open the full editor" switches on purpose', async () => {
    seedFullMode()
    const user = userEvent.setup()
    const screenSize = fakeScreen(700)
    mockEditor()
    renderRoutes(routes, '/storefront/builder/doc-1')
    await screen.findByTestId('quick-editor', {}, { timeout: 5000 })
    screenSize.resize(1024)
    expect(screen.getByTestId('quick-editor')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Open the full editor' }))
    expect(await screen.findByRole('banner', { name: 'Editor toolbar' }, { timeout: 5000 })).toBeInTheDocument()
  })
})

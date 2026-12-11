import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { documentOf, elementNode, payloadOf } from './builder/test-payload'
import { storefrontRoutes } from './routes'
import { bootstrapFixture, cartFixture } from './test-fixtures'
import type { StorefrontBootstrap } from './types'

/** LW: the builder logo uses its Width when set; otherwise its Height, as before. */

const LOGO = { id: 'logo-1', url: '/storage/media/o/logo.png', srcset: '', width: 600, height: 120, alt: 'Berry' }

function renderHeaderWithLogo(props: Record<string, unknown>) {
  const base = bootstrapFixture()
  const header = payloadOf(documentOf([elementNode('logo', 'e_logo', props)]), { key: 'header', title: 'Header' })
  const builder: StorefrontBootstrap['builder'] = { home: false, header, footer: null }
  mockApi({
    'GET /store/bootstrap': ok(bootstrapFixture({ builder, theme: { ...base.theme, logo: LOGO } })),
    'GET /store/cart': ok(cartFixture()),
    'GET /store/wishlist': ok({ items: [] }),
  })
  renderRoutes(storefrontRoutes, '/cart')
}

describe('builder logo width', () => {
  it('sizes the picture by its height when the width is Auto', async () => {
    renderHeaderWithLogo({ height: 56 })
    const img = (await screen.findAllByTestId('builder-logo'))[0]?.querySelector('img') as HTMLImageElement
    expect(img.style.height).toBe('56px')
    expect(img.style.width).toBe('')
    expect(img).toHaveClass('w-auto', 'max-w-full')
  })

  it('uses the set width, the height following the picture, never wider than its column', async () => {
    renderHeaderWithLogo({ height: 56, width: 260 })
    const img = (await screen.findAllByTestId('builder-logo'))[0]?.querySelector('img') as HTMLImageElement
    expect(img.style.width).toBe('260px')
    expect(img.style.height).toBe('')
    expect(img).toHaveClass('h-auto', 'max-w-full')
    expect(img).toHaveAttribute('sizes', '260px')
  })
})

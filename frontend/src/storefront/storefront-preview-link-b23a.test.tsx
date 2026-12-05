import { screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { documentOf, elementNode, payloadOf } from './builder/test-payload'
import { isStaffView } from './insights/privacy'
import { isDraftPreviewUrl } from './api'
import { isPreviewContext } from './assistant/visibility'
import { openPreviewLink, previewLinkActive, previewLinkToken, resetPreviewLinkForTests, withPreviewLink } from './preview-link'
import { storefrontRoutes } from './routes'
import { bootstrapFixture, cartFixture, resetLocale } from './test-fixtures'

/*
 * B23a: a phone preview link follows the shopper through the store — the token the store was
 * opened with goes back on the address after each navigation and on clicked same-origin links,
 * every /store/* request carries it, and the token never reaches canonical / og:url; such pages
 * are noindex previews.
 */

const TOKEN = 'Abc_def-0123456789Abc_def-0123456789Abc_def'

afterEach(() => {
  resetPreviewLinkForTests()
  resetLocale()
  localStorage.clear()
  vi.unstubAllGlobals()
  document.head.innerHTML = ''
  window.history.replaceState(null, '', '/')
})

const searchOf = (input: unknown) => new URL(String(input), 'http://localhost').searchParams

describe('phone preview link: the token (B23a)', () => {
  it('is remembered only from a well-formed link, and only then counts as a preview', () => {
    openPreviewLink('?preview=draft&preview_token=short')
    expect(previewLinkActive()).toBe(false)
    expect(previewLinkToken('')).toBeNull()
    expect(isDraftPreviewUrl('')).toBe(false)

    openPreviewLink(`?preview=draft&preview_token=${TOKEN}`)
    expect(previewLinkActive()).toBe(true)
    expect(previewLinkToken('')).toBe(TOKEN)
    // The address's own token wins.
    expect(previewLinkToken('?preview_token=other')).toBe('other')
    expect(isDraftPreviewUrl('')).toBe(true)
    expect(isStaffView({ pathname: '/shop', search: '' })).toBe(true)
    expect(isPreviewContext({ pathname: '/shop', search: '' })).toBe(true)
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0)
  })

  it('goes on this store’s links only', () => {
    const origin = 'http://berry.test'
    expect(withPreviewLink('/shop', origin)).toBe('/shop')
    openPreviewLink(`?preview_token=${TOKEN}`)
    expect(withPreviewLink('/shop?sort=new#top', origin)).toBe(`/shop?sort=new&preview_token=${TOKEN}#top`)
    expect(withPreviewLink('http://berry.test/p/eid', origin)).toBe(`http://berry.test/p/eid?preview_token=${TOKEN}`)
    expect(withPreviewLink(`/p/eid?preview_token=${TOKEN}`, origin)).toBe(`/p/eid?preview_token=${TOKEN}`)
    expect(withPreviewLink('https://other.test/p/eid', origin)).toBe('https://other.test/p/eid')
    expect(withPreviewLink('/admin/store', origin)).toBe('/admin/store')
    expect(withPreviewLink('mailto:hi@berry.test', origin)).toBe('mailto:hi@berry.test')
  })
})

describe('phone preview link: following the shopper (B23a)', () => {
  function serve() {
    return mockApi({
      'GET /store/bootstrap': ok(bootstrapFixture()),
      'GET /store/homepage': ok({ sections: [], preview: false }),
      'GET /store/account/me': ok(null),
      'GET /store/cart': ok(cartFixture()),
      'GET /store/wishlist': ok({ items: [] }),
      'GET /store/builder/pages/eid-sale': ok(payloadOf(documentOf([elementNode('heading', 'e_h', { text: 'Eid sale draft', level: 1 })]), { key: 'landing:eid-sale', title: 'Eid sale', source: 'draft' })),
    })
  }

  it('keeps the token on the address after navigating, sends it with every request, and keeps it out of canonical / og:url', async () => {
    openPreviewLink(`?preview=draft&preview_token=${TOKEN}`)
    const fetchMock = serve()
    const { router } = renderRoutes(storefrontRoutes, `/?preview=draft&preview_token=${TOKEN}`)
    await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/store/bootstrap'))).toBe(true))

    // An in-store link (as a <Link> navigates): the token goes back on the address.
    await router.navigate('/p/eid-sale')
    expect(await screen.findByRole('heading', { level: 1, name: 'Eid sale draft' })).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.search).toBe(`?preview_token=${TOKEN}`))
    expect(router.state.location.pathname).toBe('/p/eid-sale')
    const page = fetchMock.mock.calls.find(([input]) => String(input).includes('/store/builder/pages/eid-sale'))!
    expect(searchOf(page[0]).get('preview_token')).toBe(TOKEN)
    for (const [input] of fetchMock.mock.calls.filter(([input]) => String(input).includes('/store/'))) expect(searchOf(input).get('preview_token')).toBe(TOKEN)

    await waitFor(() => expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow'))
    expect(document.head.querySelector('link[rel="canonical"]')!.getAttribute('href')).not.toContain('preview_token')
    expect(document.head.querySelector('meta[property="og:url"]')!.getAttribute('content')).not.toContain('preview_token')

    // A plain same-origin link gets the token on its href when clicked; another site's link does not.
    const plain = document.createElement('a')
    plain.href = '/pages/about'
    plain.textContent = 'About'
    const away = document.createElement('a')
    away.href = 'https://elsewhere.test/'
    for (const link of [plain, away]) {
      link.addEventListener('click', (event) => event.preventDefault())
      document.body.appendChild(link)
      link.click()
    }
    expect(plain.getAttribute('href')).toBe(`${window.location.origin}/pages/about?preview_token=${TOKEN}`)
    expect(away.getAttribute('href')).toBe('https://elsewhere.test/')
    plain.remove()
    away.remove()
  })

  it('does nothing without a link', async () => {
    const fetchMock = serve()
    const { router } = renderRoutes(storefrontRoutes, '/')
    await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/store/bootstrap'))).toBe(true))
    await router.navigate('/p/eid-sale')
    expect(await screen.findByRole('heading', { level: 1, name: 'Eid sale draft' })).toBeInTheDocument()
    expect(router.state.location.search).toBe('')
    expect(fetchMock.mock.calls.every(([input]) => !searchOf(input).has('preview_token'))).toBe(true)
  })
})

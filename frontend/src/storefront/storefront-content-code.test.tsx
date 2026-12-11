import { screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { documentOf, elementNode, payloadOf } from './builder/test-payload'
import { storefrontRoutes } from './routes'
import { bootstrapFixture, cartFixture, resetLocale } from './test-fixtures'
import type { StorePage } from './types'

/*
 * RP CP1 / CP2 on the store: a content page written as HTML code keeps the server's markup at the
 * store's width, and the page's own CSS is nested under the page so it can't reach the header,
 * footer or other pages.
 */

afterEach(() => resetLocale())

const base: StorePage = { slug: 'about', title: 'About us', template: 'default', body_html: '<p>Hi</p>', published_at: null, seo_title: null, seo_description: null, updated_at: null }

function renderPage(page: StorePage) {
  mockApi({
    'GET /store/bootstrap': ok(bootstrapFixture()),
    'GET /store/pages/about': ok(page),
    'GET /store/cart': ok(cartFixture()),
    'GET /store/wishlist': ok({ items: [] }),
  })
  return renderRoutes(storefrontRoutes, '/pages/about')
}

describe('content pages with HTML code and CSS', () => {
  it('renders an HTML-mode body as sent, at the store width, with its CSS scoped to the page', async () => {
    renderPage({ ...base, html_mode: true, body_html: '<section class="hero" id="top"><h2>Welcome</h2></section>', custom_css: '.hero { padding: 2rem; } @media (max-width: 639px) { .hero { padding: 1rem; } }' })

    const heading = await screen.findByRole('heading', { name: 'Welcome' })
    const section = heading.closest('section.hero')!
    expect(section).toHaveAttribute('id', 'top')
    const body = section.closest('[data-html-mode="true"]')!
    expect(body).toHaveClass('sf-rich-text')
    expect(body.parentElement).not.toHaveClass('max-w-3xl')

    const article = heading.closest('article')!
    expect(article).toHaveAttribute('data-cms-page', 'about')
    expect(screen.getByTestId('page-css').textContent).toBe('[data-cms-page="about"]{.hero { padding: 2rem; } @media (max-width: 639px) { .hero { padding: 1rem; } }}')
    expect(article).toContainElement(screen.getByTestId('page-css'))
  })

  it('keeps the narrow column and adds no style for a visual page without CSS', async () => {
    renderPage(base)
    const text = await screen.findByText('Hi')
    expect(text.closest('.sf-rich-text')?.parentElement).toHaveClass('mx-auto', 'max-w-3xl')
    expect(screen.queryByTestId('page-css')).toBeNull()
  })

  it('scopes the CSS on a page designed with the page builder too', async () => {
    const builder = payloadOf(documentOf([elementNode('heading', 'e_h', { text: 'Designed', level: 2 })]), { key: 'cms:p-1' })
    renderPage({ ...base, custom_css: '.b-section { gap: 1rem; }', builder })
    await screen.findByRole('heading', { name: 'Designed' })
    expect(screen.getByTestId('content-page')).toHaveAttribute('data-cms-page', 'about')
    expect(screen.getByTestId('page-css').textContent).toBe('[data-cms-page="about"]{.b-section { gap: 1rem; }}')
  })
})

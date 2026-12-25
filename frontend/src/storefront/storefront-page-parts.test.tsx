import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { elementPropProblems } from './builder/prop-problems'
import { elementMeta, isAllowedIn, isAllowedInTemplate } from './builder/registry'
import { templateHasH1 } from './builder/templates/enabled'
import { NOT_FOUND_PART_TYPES, PAGE_PART_TYPES, POST_PART_TYPES, type PagePartType } from './builder/templates/page-parts'
import { documentOf, elementNode, payloadOf } from './builder/test-payload'
import type { Element } from './builder/types'
import { storefrontRoutes } from './routes'
import { blogPostDetail, blogPostRow, bootstrapFixture, resetLocale } from './test-fixtures'
import type { StorefrontBootstrap } from './types'

/* PP1: the blog post page and the "page not found" page made of their own parts — each drawn as the design chose, the post still the route's. */

afterEach(() => resetLocale())

const ALL_OFF = { shop: false, category: false, brand: false, search: false, blog_post: false, order: false, not_found: false, cart: false, checkout: false }
const bootstrap = (templates: Partial<typeof ALL_OFF>): StorefrontBootstrap => ({ ...bootstrapFixture(), builder: { home: false, templates: { ...ALL_OFF, ...templates } } })
const template = (key: string, ...elements: Element[]) => payloadOf(documentOf(elements), { key: `template:${key}`, title: key })
const part = (type: PagePartType, props: Record<string, unknown> = {}) => elementNode(type, `e_${type}`, props)

function requestsTo(fetchMock: ReturnType<typeof mockApi>, pathname: string): number {
  return fetchMock.mock.calls.map(([input]) => new URL(String(input), 'http://localhost')).filter((url) => url.pathname === `/api/v1${pathname}`).length
}

function openPost(elements: Element[], post = blogPostDetail('mango-smoothie')) {
  const fetchMock = mockApi({
    'GET /store/bootstrap': ok(bootstrap({ blog_post: true })),
    'GET /store/blog/mango-smoothie': ok(post),
    'GET /store/builder/templates/blog_post': ok(template('blog_post', ...elements)),
  })
  return { fetchMock, ...renderRoutes(storefrontRoutes, '/blog/mango-smoothie') }
}

function openUnknown(elements: Element[]) {
  mockApi({
    'GET /store/bootstrap': ok(bootstrap({ not_found: true })),
    'GET /store/builder/templates/not_found': ok(template('not_found', ...elements)),
  })
  return renderRoutes(storefrontRoutes, '/no-such-page')
}

describe('the parts’ rules', () => {
  it('registers each for its own page only, with defaults that pass', () => {
    for (const type of PAGE_PART_TYPES) expect(elementPropProblems(type, elementMeta(type)!.props), type).toEqual([])
    for (const type of POST_PART_TYPES) {
      expect([isAllowedInTemplate(type, 'blog_post'), isAllowedInTemplate(type, 'not_found'), isAllowedInTemplate(type, 'shop'), isAllowedIn(type, 'page')], type).toEqual([true, false, false, false])
      expect(elementMeta(type)!.group, type).toBe('post')
    }
    for (const type of NOT_FOUND_PART_TYPES) {
      expect([isAllowedInTemplate(type, 'not_found'), isAllowedInTemplate(type, 'blog_post'), isAllowedInTemplate(type, 'cart'), isAllowedIn(type, 'page')], type).toEqual([true, false, false, false])
      expect(elementMeta(type)!.group, type).toBe('not_found')
    }
    expect(elementMeta('post_related')!.translatable).toEqual(['title'])
    expect(elementMeta('not_found_text')!.translatable).toEqual(['heading', 'text'])
    expect(elementMeta('not_found_links')!.translatable).toEqual(['shop_label', 'home_label'])
    expect(elementMeta('post_content')!.translatable).toEqual([])
  })

  it('checks the props like the server', () => {
    expect(elementPropProblems('post_header', { ...elementMeta('post_header')!.props, show_title: 'yes', show_meta: 0 }).map((problem) => problem.path).sort()).toEqual(['show_meta', 'show_title'])
    expect(elementPropProblems('post_related', { title: 'x'.repeat(81) }).map((problem) => `${problem.path}:${problem.code}`)).toEqual(['title:too_long'])
    expect(elementPropProblems('not_found_text', { show_code: true, heading: 'x'.repeat(121), text: 'y'.repeat(401) }).map((problem) => problem.path).sort()).toEqual(['heading', 'text'])
    expect(elementPropProblems('not_found_links', { show_shop: true, shop_label: 'x'.repeat(41), show_home: 'no', home_label: '' }).map((problem) => problem.path).sort()).toEqual(['shop_label', 'show_home'])
  })

  it('counts the post’s title and the message’s heading as the page’s main heading', () => {
    expect(templateHasH1(template('blog_post', part('post_header'), part('post_content')).sections)).toBe(true)
    expect(templateHasH1(template('blog_post', part('post_header', { show_title: false }), part('post_content')).sections)).toBe(false)
    expect(templateHasH1(template('blog_post', part('post_content')).sections)).toBe(false)
    expect(templateHasH1(template('not_found', part('not_found_text')).sections)).toBe(true)
    expect(templateHasH1(template('not_found', part('not_found_links')).sections)).toBe(false)
  })
})

describe('a blog post page made of parts', () => {
  it('draws every part from the one post the page loaded', async () => {
    const post = blogPostDetail('mango-smoothie', {
      prev: { slug: 'green-tea', title: 'Green Tea' },
      next: { slug: 'iced-coffee', title: 'Iced Coffee' },
      related: [blogPostRow('orange-juice'), blogPostRow('apple-pie')],
    })
    const { fetchMock } = openPost([part('post_header'), part('post_cover'), part('post_content'), part('post_share'), part('post_navigation'), part('post_related', { title: 'Keep reading' })], post)

    expect(await screen.findByRole('heading', { level: 1, name: 'Mango Smoothie' })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    const header = screen.getByTestId('builder-post-header')
    expect(within(header).getByRole('navigation', { name: /breadcrumb/i })).toBeInTheDocument()
    expect(header).toHaveTextContent(/Rina/)
    expect(within(await screen.findByTestId('builder-post-content')).getByText(/Start with ripe mangoes/)).toBeInTheDocument()
    expect(screen.getByTestId('builder-post-cover').querySelector('img')).not.toBeNull()
    expect(within(screen.getByTestId('builder-post-share')).getByTestId('share-bar')).toBeInTheDocument()
    const navigation = screen.getByTestId('builder-post-navigation')
    expect(within(navigation).getByRole('link', { name: 'Recipes' })).toHaveAttribute('href', '/blog/category/recipes')
    expect(within(navigation).getByRole('link', { name: /Green Tea/ })).toHaveAttribute('href', '/blog/green-tea')
    expect(within(navigation).getByRole('link', { name: /Iced Coffee/ })).toHaveAttribute('rel', 'next')
    const related = screen.getByTestId('builder-post-related')
    expect(within(related).getByRole('heading', { level: 2, name: 'Keep reading' })).toBeInTheDocument()
    expect(within(related).getAllByTestId('blog-card')).toHaveLength(2)

    await waitFor(() => expect(document.title).toBe('Mango Smoothie | Berry Kids'))
    expect(requestsTo(fetchMock, '/store/blog/mango-smoothie')).toBe(1)
  })

  it('leaves out what the design switched off, and what the post has not got', async () => {
    const post = blogPostDetail('mango-smoothie', { cover: null, category: null })
    openPost([part('post_header', { show_breadcrumbs: false, show_meta: false }), part('post_cover'), part('post_content'), part('post_navigation'), part('post_related')], post)

    expect(await screen.findByRole('heading', { level: 1, name: 'Mango Smoothie' })).toBeInTheDocument()
    const header = screen.getByTestId('builder-post-header')
    expect(within(header).queryByRole('navigation')).toBeNull()
    expect(header).not.toHaveTextContent(/Rina/)
    await screen.findByTestId('builder-post-content')
    // No cover, no category, no neighbours, nothing related: those parts draw nothing at all.
    expect(screen.queryByTestId('builder-post-cover')).toBeNull()
    expect(screen.queryByTestId('builder-post-navigation')).toBeNull()
    expect(screen.queryByTestId('builder-post-related')).toBeNull()
    expect(screen.queryByTestId('share-bar')).toBeNull()
    expect(screen.queryByTestId('template-outline')).toBeNull()
  })

  it('keeps one main heading when the title is left out of the header, and the standard heading on related posts', async () => {
    openPost([part('post_header', { show_title: false }), part('post_content'), part('post_related')], blogPostDetail('mango-smoothie', { related: [blogPostRow('orange-juice')] }))
    await screen.findByTestId('builder-post-content')
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(within(screen.getByTestId('builder-post-header')).queryByRole('heading')).toBeNull()
    expect(await screen.findByRole('heading', { level: 2, name: 'Related posts' })).toBeInTheDocument()
  })
})

describe('the whole post and message in the store', () => {
  it('carry no editor marks: those are the canvas’s only', async () => {
    openPost([elementNode('blog_post_body', 'e_post')], blogPostDetail('mango-smoothie', { related: [blogPostRow('orange-juice')] }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Mango Smoothie' })).toBeInTheDocument()
    expect(await screen.findByText(/Start with ripe mangoes/)).toBeInTheDocument()
    expect(document.querySelector('[data-builder-item]')).toBeNull()
  })

  it('the same for the message', async () => {
    openUnknown([elementNode('not_found_message', 'e_nf')])
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
    expect(document.querySelector('[data-builder-item]')).toBeNull()
  })
})

describe('a “page not found” page made of parts', () => {
  it('draws the heading, the search box and the buttons with the design’s own words', async () => {
    openUnknown([
      part('not_found_text', { heading: 'Lost in the juice aisle', text: 'Try a search.' }),
      part('not_found_search'),
      part('not_found_links', { shop_label: 'See all juices', home_label: 'Start over' }),
    ])
    expect(await screen.findByRole('heading', { level: 1, name: 'Lost in the juice aisle' })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    const text = screen.getByTestId('builder-not-found-text')
    expect(within(text).getByText('404')).toBeInTheDocument()
    expect(within(text).getByText('Try a search.')).toBeInTheDocument()
    expect(within(screen.getByTestId('builder-not-found-search')).getByRole('search')).toBeInTheDocument()
    const links = screen.getByTestId('builder-not-found-links')
    expect(within(links).getByRole('link', { name: 'See all juices' })).toHaveAttribute('href', '/shop')
    expect(within(links).getByRole('link', { name: 'Start over' })).toHaveAttribute('href', '/')
    await waitFor(() => expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain('noindex'))
  })

  it('uses the standard words when none are given, and leaves out what is switched off', async () => {
    openUnknown([part('not_found_text', { show_code: false }), part('not_found_links', { show_home: false })])
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
    expect(within(screen.getByTestId('builder-not-found-text')).queryByText('404')).toBeNull()
    const links = within(screen.getByTestId('builder-not-found-links')).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/shop'])
    expect(links[0]).toHaveTextContent('Browse the shop')
    expect(screen.queryByTestId('builder-not-found-search')).toBeNull()
  })
})

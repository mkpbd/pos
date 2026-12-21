import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { BlogPost, CmsPage, NewsletterCampaign } from '@/features/content/api'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** Module audit 14 (docs/audit/modules/content-media-audit.md): CM-01 and CM-02. */

const editor = () => makeCurrentUser({ permissions: ['cms.manage', 'media.manage'] })
const paged = (items: unknown[], meta: Record<string, unknown> = {}) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 3 }, ...meta })

const campaign = (overrides: Partial<NewsletterCampaign> = {}): NewsletterCampaign => ({
  id: 'nc-1', subject: 'Eid offers', body: 'Hello', status: 'failed', recipients_count: 5, sent_count: 2, sent_at: null,
  created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z', ...overrides,
})

const page = (overrides: Partial<CmsPage> = {}): CmsPage => ({
  id: 'p-1', slug: 'about-us', title: 'About us', template: 'default', status: 'draft', is_visible: false, published_at: null,
  seo_title: null, seo_description: null, updated_at: '2026-10-01T00:00:00+00:00', body_html: '<p>Hello</p>', ...overrides,
})

const post = (overrides: Partial<BlogPost> = {}): BlogPost => ({
  id: 'bp-1', slug: 'five-eid-desserts', title: 'Five Eid desserts', excerpt: 'Sweet ideas', status: 'draft', state: 'draft', published_at: null,
  category: { id: 'bc-1', name: 'Recipes', slug: 'recipes' }, category_id: 'bc-1', author: { id: 'u-1', name: 'Nadia Admin' }, cover_media_id: null,
  cover: null, reading_minutes: 3, updated_at: '2026-10-20T04:00:00+00:00', body_html: '<p>Hello</p>', seo_title: null, seo_description: null, ...overrides,
})

describe('CM-01: a newsletter send that stopped can be resumed', () => {
  it('shows how far it got and resumes it', async () => {
    const user = userEvent.setup()
    let current = campaign()
    let resumed = 0
    mockApi({
      'GET /auth/me': ok(editor()),
      'GET /newsletter/campaigns/nc-1': () => ok(current),
      'GET /newsletter/subscribers/summary': ok({ confirmed: 5, pending: 0, unsubscribed: 0 }),
      'POST /newsletter/campaigns/nc-1/resume': () => {
        resumed++
        current = campaign({ status: 'sending', sent_count: 2 })
        return { status: 202, body: { success: true, data: current, meta: { request_id: 't' } } }
      },
    })
    renderRoutes(routes, '/marketing/newsletter/nc-1')

    expect(await screen.findByRole('alert')).toHaveTextContent('Sending stopped after 2 of 5 subscribers. Resume sends it to the rest; nobody gets it twice.')
    expect(screen.getByText('Stopped')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Resume sending' }))

    expect(await screen.findByText('Sending… 2 of 5 subscribers so far.')).toBeInTheDocument()
    expect(resumed).toBe(1)
    expect(screen.queryByRole('button', { name: 'Resume sending' })).not.toBeInTheDocument()
  })

  it('lists a stopped campaign with its count', async () => {
    mockApi({
      'GET /auth/me': ok(editor()),
      'GET /newsletter/campaigns': paged([campaign()]),
      'GET /newsletter/subscribers/summary': ok({ confirmed: 5, pending: 0, unsubscribed: 0 }),
    })
    renderRoutes(routes, '/marketing/newsletter')

    const row = (await screen.findByRole('link', { name: 'Eid offers' })).closest('tr') as HTMLElement
    expect(row).toHaveTextContent('Stopped')
    expect(row).toHaveTextContent('2 / 5')
  })
})

describe('CM-02: page and blog lists keep their filters and Back returns to them', () => {
  it('pages: filters come from the URL and the page editor goes back to them', async () => {
    const user = userEvent.setup()
    const queries: URLSearchParams[] = []
    mockApi({
      'GET /auth/me': ok(editor()),
      'GET /cms/pages': (_init, url) => {
        queries.push(url.searchParams)
        return paged([page()])
      },
      'GET /cms/pages/p-1': ok(page()),
    })
    renderRoutes(routes, '/content/pages?q=about&status=draft&page=2')

    expect(await screen.findByLabelText('Search pages')).toHaveValue('about')
    await user.click(await screen.findByRole('link', { name: 'About us' }))
    const last = queries[queries.length - 1] ?? new URLSearchParams()
    expect([last.get('search'), last.get('status'), last.get('page')]).toEqual(['about', 'draft', '2'])
    expect(await screen.findByRole('link', { name: /All pages/ })).toHaveAttribute('href', '/content/pages?q=about&status=draft&page=2')
  })

  it('blog: filters come from the URL and the post editor goes back to them', async () => {
    const user = userEvent.setup()
    const queries: URLSearchParams[] = []
    mockApi({
      'GET /auth/me': ok(editor()),
      'GET /cms/blog-categories': ok([{ id: 'bc-1', name: 'Recipes', slug: 'recipes', description: null, sort_order: 0, post_count: 1 }]),
      'GET /cms/blog-posts': (_init, url) => {
        queries.push(url.searchParams)
        return paged([post()], { status_counts: { all: 1, published: 0, scheduled: 0, draft: 1 } })
      },
      'GET /cms/blog-posts/bp-1': ok(post()),
      'GET /media': ok([], { pagination: { current_page: 1, per_page: 24, total: 0, last_page: 1 } }),
    })
    renderRoutes(routes, '/content/blog?tab=draft&category=bc-1&q=eid&page=2')

    expect(await screen.findByLabelText('Search posts')).toHaveValue('eid')
    await user.click(await screen.findByRole('link', { name: 'Five Eid desserts' }))
    const last = queries[queries.length - 1] ?? new URLSearchParams()
    expect([last.get('search'), last.get('status'), last.get('category_id'), last.get('page')]).toEqual(['eid', 'draft', 'bc-1', '2'])
    expect(await screen.findByRole('link', { name: /All posts/ })).toHaveAttribute('href', '/content/blog?tab=draft&category=bc-1&q=eid&page=2')
  })

  it('pages: opened by URL, the back link is the plain list', async () => {
    mockApi({ 'GET /auth/me': ok(editor()), 'GET /cms/pages/p-1': ok(page()) })
    renderRoutes(routes, '/content/pages/p-1')

    expect(await screen.findByRole('link', { name: /All pages/ })).toHaveAttribute('href', '/content/pages')
  })
})

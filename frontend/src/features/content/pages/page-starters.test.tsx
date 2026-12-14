import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { CmsPage } from '@/features/content/api'
import { fillStarter, PAGE_STARTERS } from '@/features/content/page-starters'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** CE1: ready-made pages, text stats and "Start from English" in the page editor. */

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, ...toasts }) }
})

const editor = () => makeCurrentUser({ permissions: ['cms.manage', 'storefront.view', 'storefront.manage', 'media.manage'] })

const saved = (overrides: Partial<CmsPage> = {}): CmsPage => ({
  id: 'p-9', slug: 'return-policy', title: 'Return and refund policy', template: 'default', status: 'draft', is_visible: false, published_at: null,
  seo_title: null, seo_description: null, updated_at: '2026-12-14T00:00:00+00:00', body_html: '<p>x</p>', ...overrides,
})

describe('ready-made pages (CE1)', () => {
  it('only uses formatting the server keeps, names the shop and has no Bengali digits', () => {
    for (const key of PAGE_STARTERS) {
      const s = fillStarter(key, 'Corner Shop')
      for (const html of [s.body, s.bn.body_html]) {
        const tags = [...html.matchAll(/<\/?([a-z0-9]+)/g)].map((m) => m[1])
        expect(tags.every((tag) => ['p', 'h2', 'h3', 'h4', 'strong', 'em', 'a', 'ul', 'ol', 'li', 'table', 'tbody', 'tr', 'th', 'td', 'hr', 'div', 'details', 'summary'].includes(tag!))).toBe(true)
        expect(html).not.toContain('{shop}')
      }
      expect(`${s.title}${s.seoTitle}${s.seoDescription}${s.bn.title}${s.bn.seo_title}${s.bn.seo_description}`).not.toContain('{shop}')
      expect(/[০-৯]/u.test(JSON.stringify(s))).toBe(false)
    }
    expect(fillStarter('about', null).seoTitle).toBe('About our shop')
  })

  it('fills a new page from a ready-made one in English and Bangla, and saves it', async () => {
    toasts.success.mockReset()
    const user = userEvent.setup()
    let created: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(editor()),
      'POST /cms/pages': (init) => {
        created = JSON.parse(String(init.body)) as Record<string, unknown>
        return { status: 201, body: { success: true, data: saved(), meta: {} } }
      },
      'GET /cms/pages/p-9': ok(saved()),
    })
    const { router } = renderRoutes(routes, '/content/pages/new')

    const starters = await screen.findByTestId('page-starters')
    await user.click(within(starters).getByRole('button', { name: 'Return policy' }))
    expect(screen.getByLabelText('Title')).toHaveValue('Return and refund policy')
    expect(screen.getByLabelText('Address')).toHaveValue('return-policy')
    expect(screen.getByRole('textbox', { name: 'Page text' })).toHaveTextContent('How to return')
    expect(screen.getByTestId('page-text-stats')).toHaveTextContent(/\d+ words · about 1 min to read/)
    expect(toasts.success).toHaveBeenCalledWith('Page filled in. Change the parts in [brackets], then create the page.')

    await user.click(screen.getByRole('button', { name: 'Create page' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/content/pages/p-9'))
    expect(created).toMatchObject({ title: 'Return and refund policy', slug: 'return-policy', seo_title: 'Return and refund policy – Corner Shop' })
    const bn = (created!.translations as Record<string, Record<string, string>>).bn!
    expect(bn.title).toBe('রিটার্ন ও রিফান্ড নীতি')
    expect(bn.body_html).toContain('কীভাবে ফেরত দেবেন')
    expect(String(created?.body_html)).toContain('<h2>Returns</h2>')
  })

  it('asks before replacing what was written', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(editor()) })
    renderRoutes(routes, '/content/pages/new')

    await user.type(await screen.findByLabelText('Title'), 'My page')
    await user.click(within(screen.getByTestId('page-starters')).getByRole('button', { name: 'FAQ' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Replace what you wrote?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByLabelText('Title')).toHaveValue('My page')

    await user.click(within(screen.getByTestId('page-starters')).getByRole('button', { name: 'FAQ' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Replace' }))
    expect(screen.getByLabelText('Title')).toHaveValue('Frequently asked questions')
  })

  it('has no ready-made pages on a saved page', async () => {
    mockApi({ 'GET /auth/me': ok(editor()), 'GET /cms/pages/p-9': ok(saved()) })
    renderRoutes(routes, '/content/pages/p-9')
    await screen.findByLabelText('Title')
    expect(screen.queryByTestId('page-starters')).not.toBeInTheDocument()
  })

  it('copies the English texts into the empty Bangla fields with "Start from English"', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(editor()), 'GET /cms/pages/p-9': ok(saved({ title: 'Shipping', seo_title: 'Shipping info', translations: { bn: { seo_title: 'শিপিং' } } })) })
    renderRoutes(routes, '/content/pages/p-9')
    await screen.findByLabelText('Title')

    // Something is translated already, so the section is open.
    await user.click(await screen.findByRole('button', { name: 'Start from English' }))
    expect(screen.getByLabelText('Title in Bangla')).toHaveValue('Shipping')
    // A Bangla text already written is kept.
    expect(screen.getByLabelText('SEO title in Bangla')).toHaveValue('শিপিং')
    expect(screen.queryByRole('button', { name: 'Start from English' })).not.toBeInTheDocument()
  })
})

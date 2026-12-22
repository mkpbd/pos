import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { CmsPage } from '@/features/content/api'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: vi.fn(), success: vi.fn(), message: vi.fn() }) }
})

/** UX-CM-01..04: the Content & Media UI/UX review fixes (docs/audit/modules/content-media-ui-ux-improvement.md). */

const editor = () => makeCurrentUser({ permissions: ['cms.manage', 'storefront.view', 'storefront.manage', 'media.manage'], ai_enabled: true })
const paged = (items: unknown[], meta: Record<string, unknown> = {}) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 }, ...meta })
const page = (overrides: Partial<CmsPage> = {}): CmsPage => ({
  id: 'p-9', slug: 'delivery', title: 'Delivery', template: 'default', status: 'draft', is_visible: false, published_at: null,
  seo_title: 'Delivery times', seo_description: null, updated_at: '2026-12-14T00:00:00+00:00', body_html: '<p>We send things fast.</p>', ...overrides,
})
const overlay = () => document.querySelector('[data-slot="dialog-overlay"]') as Element
const NOTE = 'Fields marked * are required.'

// jsdom has no layout for text ranges; ProseMirror measures one when it scrolls the selection into view.
beforeAll(() => {
  Range.prototype.getClientRects ??= () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList
  Range.prototype.getBoundingClientRect ??= () => new DOMRect()
})

describe('Pages and blog posts ask before unsaved work is left (UX-CM-01, UX-CM-03)', () => {
  it('guards an edited page until it is saved, and marks title and address', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(editor()),
      'GET /cms/pages/p-9': ok(page()),
      'PATCH /cms/pages/p-9': ok(page({ title: 'Delivery and returns' })),
      'GET /cms/pages': paged([]),
    })
    const { router } = renderRoutes(routes, '/content/pages/p-9')

    const title = await screen.findByLabelText('Title')
    expect(screen.getByText(NOTE)).toBeInTheDocument()
    expect(title).toHaveAttribute('aria-required', 'true')
    expect(screen.getByLabelText('Address')).toHaveAttribute('aria-required', 'true')

    await user.type(title, ' and returns')
    act(() => { void router.navigate('/content/pages') })
    const leave = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(leave).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/content/pages/p-9')
    expect(screen.getByLabelText('Title')).toHaveValue('Delivery and returns')

    // Saved: the same link leaves at once.
    await user.click(screen.getByRole('button', { name: 'Save page' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save page' })).toBeEnabled())
    act(() => { void router.navigate('/content/pages') })
    await waitFor(() => expect(router.state.location.pathname).toBe('/content/pages'))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('guards a new blog post being written', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(editor()),
      'GET /cms/blog-categories': ok([]),
      'GET /cms/blog-posts': paged([]),
      'GET /media': paged([]),
    })
    const { router } = renderRoutes(routes, '/content/blog/new')

    const title = await screen.findByLabelText('Title')
    expect(title).toHaveAttribute('aria-required', 'true')
    await user.type(title, 'Eid gift ideas')
    act(() => { void router.navigate('/content/blog') })
    const leave = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(leave).getByRole('button', { name: 'Leave anyway' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/content/blog'))
  })
})

describe('Content windows ignore stray outside clicks (UX-CM-02, UX-CM-03)', () => {
  it('keeps a typed FAQ entry open and marks question and answer', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({
      'GET /auth/me': ok(editor()),
      'GET /cms/faq': ok([]),
    })
    renderRoutes(routes, '/content/faq')

    await user.click(await screen.findByRole('button', { name: 'New entry' }))
    const dialog = await screen.findByRole('dialog', { name: 'New FAQ entry' })
    expect(within(dialog).getByText(NOTE)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Question')).toHaveAttribute('aria-required', 'true')
    await user.type(within(dialog).getByLabelText('Question'), 'Do you deliver on Friday?')
    await user.click(overlay())
    expect(screen.getByRole('dialog', { name: 'New FAQ entry' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Question')).toHaveValue('Do you deliver on Friday?')
  })

  it('keeps the AI write window open on an outside click', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({
      'GET /auth/me': ok(editor()),
      'GET /cms/pages/p-9': ok(page()),
    })
    renderRoutes(routes, '/content/pages/p-9')

    await screen.findByRole('textbox', { name: 'Page text' })
    await user.click(screen.getByRole('button', { name: 'AI' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Improve the wording' }))
    await screen.findByTestId('content-ai-dialog')
    await user.click(overlay())
    expect(screen.getByTestId('content-ai-dialog')).toBeInTheDocument()
  })
})

describe('Messages and sign-ups tell "no match" from "none yet" (UX-CM-04)', () => {
  it('says no message matches a search', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(editor()),
      'GET /cms/contact-messages': paged([], { open: 0 }),
    })
    renderRoutes(routes, '/content/messages')

    expect(await screen.findByText('No open messages')).toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: 'Search messages' }), 'zzz')
    expect(await screen.findByText('No messages match your search')).toBeInTheDocument()
    expect(screen.queryByText('Messages sent with the contact form of your store appear here.')).not.toBeInTheDocument()
  })

  it('says no sign-up matches a search', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(editor()),
      'GET /cms/newsletter-subscribers': paged([], { counts: { pending: 0, subscribed: 0, unsubscribed: 0 } }),
    })
    renderRoutes(routes, '/content/newsletter')

    expect(await screen.findByText('No sign-ups yet')).toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: 'Search subscribers' }), 'zzz')
    expect(await screen.findByText('No sign-ups match these filters')).toBeInTheDocument()
    expect(screen.queryByText('Add a newsletter section to your homepage to collect them.')).not.toBeInTheDocument()
  })
})

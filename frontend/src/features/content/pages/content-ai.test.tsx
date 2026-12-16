import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { CmsPage } from '@/features/content/api'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** CE3: AI write / improve in the page editor and "Translate with AI" in its Bangla section. */

const editor = (ai = true) => makeCurrentUser({ permissions: ['cms.manage', 'storefront.view', 'storefront.manage', 'media.manage'], ai_enabled: ai })

const page = (overrides: Partial<CmsPage> = {}): CmsPage => ({
  id: 'p-9', slug: 'delivery', title: 'Delivery', template: 'default', status: 'draft', is_visible: false, published_at: null,
  seo_title: 'Delivery times', seo_description: null, updated_at: '2026-12-14T00:00:00+00:00', body_html: '<p>We send things fast.</p>', ...overrides,
})

// jsdom has no layout for text ranges; ProseMirror measures one when it scrolls the selection into view.
beforeAll(() => {
  Range.prototype.getClientRects ??= () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList
  Range.prototype.getBoundingClientRect ??= () => new DOMRect()
})

const bodyOf = (init: RequestInit) => JSON.parse(String(init.body)) as Record<string, unknown>

describe('AI in the page editor (CE3)', () => {
  it('writes a new text from the title and notes, shown first, used on request', async () => {
    const user = userEvent.setup()
    const sent: Record<string, unknown>[] = []
    mockApi({
      'GET /auth/me': ok(editor()),
      'POST /cms/ai/texts': (init) => {
        sent.push(bodyOf(init))
        return ok({ html: '<h2>How we deliver</h2><p>We deliver in [days].</p>' })
      },
    })
    renderRoutes(routes, '/content/pages/new')

    await user.type(await screen.findByLabelText('Title'), 'Delivery')
    await user.click(screen.getByRole('button', { name: 'AI' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Write with AI…' }))
    const dialog = await screen.findByTestId('content-ai-dialog')
    expect(within(dialog).getByText(/Written for “Delivery”/)).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('What should the page say?'), 'All over Bangladesh, cash on delivery')
    await user.click(within(dialog).getByRole('radio', { name: 'Formal' }))
    await user.click(within(dialog).getByRole('radio', { name: 'Short' }))
    await user.click(within(dialog).getByRole('button', { name: 'Write' }))

    expect(await within(dialog).findByTestId('content-ai-result')).toHaveTextContent('We deliver in [days].')
    expect(sent).toEqual([{ task: 'write', language: 'en', tone: 'formal', length: 'short', title: 'Delivery', brief: 'All over Bangladesh, cash on delivery' }])
    // Nothing in the editor yet.
    expect(screen.getByRole('textbox', { name: 'Page text', hidden: true })).not.toHaveTextContent('We deliver')

    await user.click(within(dialog).getByRole('button', { name: 'Use this text' }))
    await waitFor(() => expect(screen.queryByTestId('content-ai-dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('textbox', { name: 'Page text' })).toHaveTextContent('How we deliverWe deliver in [days].')
  })

  it('improves the wording of the text there, and Undo brings the old text back', async () => {
    const user = userEvent.setup()
    let sent: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(editor()),
      'GET /cms/pages/p-9': ok(page()),
      'POST /cms/ai/texts': (init) => {
        sent = bodyOf(init)
        return ok({ html: '<p>We send your order quickly.</p>' })
      },
    })
    renderRoutes(routes, '/content/pages/p-9')

    const text = await screen.findByRole('textbox', { name: 'Page text' })
    await waitFor(() => expect(text).toHaveTextContent('We send things fast.'))
    await user.click(screen.getByRole('button', { name: 'AI' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Improve the wording' }))
    const dialog = await screen.findByTestId('content-ai-dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Improve' }))
    expect(await within(dialog).findByTestId('content-ai-result')).toHaveTextContent('We send your order quickly.')
    expect(sent).toEqual({ task: 'improve', language: 'en', tone: 'friendly', html: '<p>We send things fast.</p>' })

    await user.click(within(dialog).getByRole('button', { name: 'Use this text' }))
    await waitFor(() => expect(text).toHaveTextContent('We send your order quickly.'))
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(text).toHaveTextContent('We send things fast.')
  })

  it('says why the AI could not help', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(editor()),
      'GET /cms/pages/p-9': ok(page()),
      'POST /cms/ai/texts': fail(422, 'AI_UNAVAILABLE', 'budget', { reason: 'budget_exceeded' }),
    })
    renderRoutes(routes, '/content/pages/p-9')

    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Page text' })).toHaveTextContent('We send things fast.'))
    await user.click(screen.getByRole('button', { name: 'AI' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Improve the wording' }))
    const dialog = await screen.findByTestId('content-ai-dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Improve' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('AI allowance used up')
    // Trying again would not help.
    expect(within(dialog).getByRole('button', { name: 'Improve' })).toBeDisabled()
  })

  it('translates the English into the empty Bangla fields, or all of them when asked', async () => {
    const user = userEvent.setup()
    const sent: Record<string, unknown>[] = []
    mockApi({
      'GET /auth/me': ok(editor()),
      'GET /cms/pages/p-9': ok(page({ translations: { bn: { title: 'ডেলিভারি' } } })),
      'POST /cms/ai/texts': (init) => {
        const body = bodyOf(init)
        sent.push(body)
        return ok({
          ...(body.title ? { title: 'ডেলিভারির নিয়ম' } : {}),
          html: '<p>আমরা দ্রুত পাঠাই।</p>',
          seo_title: 'ডেলিভারির সময়',
        })
      },
    })
    renderRoutes(routes, '/content/pages/p-9')

    // Opens by itself: something is translated already.
    await user.click(await screen.findByRole('button', { name: 'Translate with AI' }))
    const ask = await screen.findByRole('dialog', { name: 'Replace Bangla you already wrote?' })
    expect(ask).toHaveTextContent('These fields have Bangla already: Title.')
    await user.click(within(ask).getByRole('button', { name: 'Only empty fields' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Translated 2 field(s). Check them before saving.')
    expect(sent[0]).toEqual({ task: 'translate', html: '<p>We send things fast.</p>', seo_title: 'Delivery times' })
    expect(screen.getByLabelText('Title in Bangla')).toHaveValue('ডেলিভারি')
    expect(screen.getByLabelText('SEO title in Bangla')).toHaveValue('ডেলিভারির সময়')
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Page text in Bangla' })).toHaveTextContent('আমরা দ্রুত পাঠাই।'))

    // Now every field has Bangla: only "Replace all" is offered.
    await user.click(screen.getByRole('button', { name: 'Translate with AI' }))
    const again = await screen.findByRole('dialog', { name: 'Replace Bangla you already wrote?' })
    expect(within(again).queryByRole('button', { name: 'Only empty fields' })).not.toBeInTheDocument()
    await user.click(within(again).getByRole('button', { name: 'Replace all' }))
    await waitFor(() => expect(screen.getByLabelText('Title in Bangla')).toHaveValue('ডেলিভারির নিয়ম'))
    expect(sent[1]).toEqual({ task: 'translate', title: 'Delivery', html: '<p>We send things fast.</p>', seo_title: 'Delivery times' })
  })

  it('offers nothing when AI is off for the shop', async () => {
    mockApi({ 'GET /auth/me': ok(editor(false)), 'GET /cms/pages/p-9': ok(page({ translations: { bn: { title: 'ডেলিভারি' } } })) })
    renderRoutes(routes, '/content/pages/p-9')

    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Page text' })).toHaveTextContent('We send things fast.'))
    expect(await screen.findByLabelText('Title in Bangla')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'AI' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Translate with AI' })).not.toBeInTheDocument()
  })
})

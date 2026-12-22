import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { marketingManager, stats } from '@/features/marketing/test-data'
import { promotion, promotionManager } from '@/features/promotions/test-data'
import { question, review, reviewModerator } from '@/features/reviews/test-data'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: vi.fn(), success: vi.fn(), message: vi.fn() }) }
})

/** UX-MK-01..05: the Marketing, Promotions & Reviews UI/UX review fixes (docs/audit/modules/marketing-ui-ux-improvement.md). */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const overlay = () => document.querySelector('[data-slot="dialog-overlay"]') as Element
const NOTE = 'Fields marked * are required.'

describe('Promotion edits survive the other tabs and are guarded on leaving (UX-MK-01, UX-MK-05)', () => {
  it('keeps unsaved Details across tabs, asks before a link, and marks the required fields', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(promotionManager()),
      'GET /notifications/unread-count': ok({ count: 0 }),
      'GET /promotions/pr-1': ok(promotion()),
      'GET /promotions/pr-1/redemptions': paged([]),
    })
    const { router } = renderRoutes(routes, '/promotions/pr-1')

    const name = await screen.findByLabelText('Name')
    expect(screen.getByText(NOTE)).toBeInTheDocument()
    expect(name).toHaveAttribute('aria-required', 'true')

    // An unsaved edit waits on the hidden Details tab.
    await user.type(name, ' extra')
    await user.click(screen.getByRole('tab', { name: /Redemptions/ }))
    await waitFor(() => expect(router.state.location.search).toBe('?tab=redemptions'))
    await user.click(screen.getByRole('tab', { name: 'Details' }))
    expect(screen.getByLabelText('Name')).toHaveValue('Juice week extra')

    act(() => { void router.navigate('/promotions') })
    const leave = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(leave).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/promotions/pr-1')
    expect(screen.getByLabelText('Name')).toHaveValue('Juice week extra')
  })
})

describe('Newsletter, tracking and Meta app ask before unsaved work is left (UX-MK-02, UX-MK-05)', () => {
  it('guards a typed newsletter message and marks subject and message', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['cms.manage'] })),
      'GET /notifications/unread-count': ok({ count: 0 }),
      'GET /newsletter/campaigns/nc-1': ok({ id: 'nc-1', subject: 'Eid offers', body: 'Hello', status: 'draft', recipients_count: 0, sent_count: 0, sent_at: null, created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z' }),
      'GET /newsletter/subscribers/summary': ok({ confirmed: 5, pending: 2, unsubscribed: 1 }),
      'GET /newsletter/campaigns': paged([]),
    })
    const { router } = renderRoutes(routes, '/marketing/newsletter/nc-1')

    const subject = await screen.findByLabelText('Subject')
    expect(screen.getByText(NOTE)).toBeInTheDocument()
    expect(subject).toHaveAttribute('aria-required', 'true')
    expect(screen.getByLabelText('Message (markdown)')).toHaveAttribute('aria-required', 'true')

    await user.type(screen.getByLabelText('Message (markdown)'), ' friends')
    act(() => { void router.navigate('/marketing/newsletter') })
    const leave = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(leave).getByRole('button', { name: 'Leave anyway' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/marketing/newsletter'))
  })

  it('guards typed tracking IDs, and leaves at once when nothing changed', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(marketingManager()),
      'GET /notifications/unread-count': ok({ count: 0 }),
      'GET /marketing/tracking': ok({
        meta_pixel_id: null, meta_capi_enabled: false, meta_capi_token_set: false, meta_test_event_code: null, ga4_measurement_id: null, tiktok_pixel_id: null,
        head_code: null, body_code: null, capi_last_status: null, capi_last_error: null, capi_last_sent_at: null, can_edit_code: true,
      }),
      'GET /marketing/stats': ok(stats()),
      'GET /marketing/campaigns': paged([]),
    })
    const { router } = renderRoutes(routes, '/marketing/tracking')

    const form = await screen.findByRole('form', { name: 'Tracking settings' })
    await user.type(within(form).getByLabelText('Pixel ID'), '12345')
    act(() => { void router.navigate('/marketing/campaigns') })
    const leave = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(leave).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/marketing/tracking')

    await user.clear(within(form).getByLabelText('Pixel ID'))
    act(() => { void router.navigate('/marketing/campaigns') })
    await waitFor(() => expect(router.state.location.pathname).toBe('/marketing/campaigns'))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})

describe('A typed answer is asked about before another question drops it (UX-MK-03)', () => {
  it('asks before answering another question; Cancel keeps the text, Discard moves on', async () => {
    const user = userEvent.setup()
    const karim = question({ id: 'q-2', name: 'Karim Ali', product: { id: 'p-2', name: 'Baby Romper', slug: null } })
    mockApi({
      'GET /auth/me': ok(reviewModerator()),
      'GET /notifications/unread-count': ok({ count: 0 }),
      'GET /reviews/questions': ok([question(), karim], { pagination: { current_page: 1, per_page: 25, total: 2, last_page: 1 }, pending_count: 2 }),
    })
    const { router } = renderRoutes(routes, '/reviews/questions')

    const rina = await screen.findByRole('listitem', { name: /from Rina Akter$/ })
    await user.click(within(rina).getByRole('button', { name: 'Answer' }))
    await user.type(within(rina).getByLabelText('Your answer'), 'Yes, real mangoes.')

    const karimCard = screen.getByRole('listitem', { name: /from Karim Ali$/ })
    await user.click(within(karimCard).getByRole('button', { name: 'Answer' }))
    let ask = await screen.findByRole('alertdialog', { name: 'Discard your answer to Rina Akter?' })
    await user.click(within(ask).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(within(rina).getByLabelText('Your answer')).toHaveValue('Yes, real mangoes.')

    act(() => { void router.navigate('/reviews') })
    const leave = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(leave).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/reviews/questions')

    await user.click(within(karimCard).getByRole('button', { name: 'Answer' }))
    ask = await screen.findByRole('alertdialog', { name: 'Discard your answer to Rina Akter?' })
    await user.click(within(ask).getByRole('button', { name: 'Discard answer' }))
    expect(await within(karimCard).findByLabelText('Your answer')).toHaveValue('')
    expect(within(rina).queryByLabelText('Your answer')).not.toBeInTheDocument()
  })
})

describe('Edit windows ignore stray outside clicks (UX-MK-04, UX-MK-05)', () => {
  it('keeps the campaign window open on an outside click and marks its name', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({
      'GET /auth/me': ok(marketingManager()),
      'GET /notifications/unread-count': ok({ count: 0 }),
      'GET /marketing/stats': ok(stats({ by_campaign: [] })),
      'GET /marketing/campaigns': paged([]),
      'GET /marketing/landing-pages': ok([]),
    })
    renderRoutes(routes, '/marketing/campaigns')

    await screen.findByText('No campaigns yet')
    await user.click(screen.getAllByRole('button', { name: /New campaign/ })[0]!)
    const dialog = await screen.findByRole('dialog', { name: 'New campaign' })
    expect(within(dialog).getByText(NOTE)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Name')).toHaveAttribute('aria-required', 'true')
    await user.type(within(dialog).getByLabelText('Name'), 'Puja offer')
    await user.click(overlay())
    expect(screen.getByRole('dialog', { name: 'New campaign' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Puja offer')
  })

  it('keeps the reject-review window open on an outside click', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({
      'GET /auth/me': ok(reviewModerator()),
      'GET /notifications/unread-count': ok({ count: 0 }),
      'GET /reviews': paged([review()]),
    })
    renderRoutes(routes, '/reviews')

    const item = await screen.findByRole('listitem', { name: /Ayesha Rahman/ })
    await user.click(within(item).getByRole('button', { name: 'Reject' }))
    const dialog = await screen.findByRole('dialog', { name: 'Reject this review?' })
    await user.type(within(dialog).getByRole('textbox'), 'Off topic')
    await user.click(overlay())
    expect(screen.getByRole('dialog', { name: 'Reject this review?' })).toBeInTheDocument()
    expect(within(dialog).getByRole('textbox')).toHaveValue('Off topic')
  })
})

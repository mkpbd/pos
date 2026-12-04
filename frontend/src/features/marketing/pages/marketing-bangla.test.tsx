import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { result, socialAccounts, socialManager, socialPost, socialSettings } from '@/features/marketing/social-test-data'
import { campaign, marketingManager, stats } from '@/features/marketing/test-data'
import type { TrackingSettings } from '@/features/marketing/tracking-api'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/**
 * BN3b: Marketing in Bangla — campaigns with their results, Facebook & Instagram posts and the
 * tracking pixels. Campaign and product names, captions and link codes are data; the fixtures keep
 * them free of English UI words. Network names (Facebook, Instagram) stay Latin.
 */

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: vi.fn(), message: vi.fn(), warning: vi.fn() }) }
})

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const eid = { id: 'cmp-1', name: 'Eid offer 2026', status: 'active' as const }

afterEach(() => resetAdminLocale())

describe('Marketing in Bangla (BN3b)', () => {
  it('shows campaigns and their results in Bangla, and a refused archive in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    const figures = stats()
    mockApi({
      'GET /auth/me': ok(marketingManager()),
      'GET /marketing/stats': ok({ ...figures, by_campaign: [{ ...figures.by_campaign[0]!, campaign: eid }, figures.by_campaign[1]!] }),
      'GET /marketing/campaigns': paged([campaign({ name: 'Eid offer 2026' }), campaign({ id: 'cmp-2', name: 'Winter launch', utm_campaign: 'winter', landing_document: null, starts_at: null, ends_at: null, short_links_count: 0 })]),
      'PATCH /marketing/campaigns/cmp-1': fail(403, 'FORBIDDEN', 'This action is unauthorized.'),
    })
    renderRoutes(routes, '/marketing/campaigns?from=2026-11-12&to=2026-11-14')

    expect(await screen.findByRole('heading', { name: 'মার্কেটিং' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('stat-visits')).toHaveTextContent('250 জন আলাদা ভিজিটর'))
    expect(screen.getByTestId('stat-orders')).toHaveTextContent('1টি বাতিল অর্ডার গোনা হয়নি')
    expect(screen.getByTestId('stat-revenue')).toHaveTextContent('13,450.50')
    const results = screen.getByRole('table', { name: 'ক্যাম্পেইন অনুযায়ী ফলাফল' })
    expect(within(results).getAllByRole('row')[2]).toHaveTextContent('সরাসরি / অন্যান্য')
    const list = await screen.findByRole('table', { name: 'ক্যাম্পেইন' })
    expect(within(list).getByText('শেষের তারিখ নেই')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'নতুন ক্যাম্পেইন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(within(list).getByRole('button', { name: 'Eid offer 2026 আর্কাইভ করুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.FORBIDDEN']))
  })

  it('shows Facebook & Instagram posts in Bangla, and a refused post in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    const partial = socialPost({
      id: 'sp-3',
      caption: 'Winter shawls are here',
      status: 'partially_published',
      results: [
        result({ target: 'facebook', status: 'published', permalink: 'https://facebook.com/demo/posts/3' }),
        result({ target: 'instagram', status: 'failed', error: { code: 'TOKEN_EXPIRED', message: 'Reconnect Facebook' } }),
      ],
      allowed_actions: ['retry'],
    })
    const idea = socialPost({ id: 'sp-4', caption: 'Eid idea', status: 'draft', published_at: null, results: [result({ target: 'facebook' })], targets: ['facebook'], allowed_actions: ['edit', 'publish', 'delete'] })
    mockApi({
      'GET /auth/me': ok(socialManager()),
      'GET /social/settings': ok(socialSettings()),
      'GET /social/accounts': ok(socialAccounts()),
      'GET /social/posts': paged([socialPost(), partial, idea]),
      'POST /social/posts/sp-4/publish': fail(422, 'SOCIAL_NOT_CONNECTED', 'Connect a Facebook Page first (Marketing → Social).'),
    })
    renderRoutes(routes, '/marketing/social')

    expect(await screen.findByTestId('social-mode')).toHaveTextContent('প্র্যাকটিস মোড (স্যান্ডবক্স)')
    const posts = await screen.findByRole('list', { name: 'পোস্ট' })
    const failed = within(posts).getByTestId('social-post-sp-3')
    expect(within(failed).getByText('আংশিক পোস্ট হয়েছে')).toBeInTheDocument()
    expect(within(failed).getByTestId('result-instagram')).toHaveTextContent(bn['marketing.social.result.TOKEN_EXPIRED'])
    expect(within(failed).getByRole('button', { name: 'Instagram-এ আবার চেষ্টা করুন' })).toBeInTheDocument()
    expect(within(posts).getByTestId('social-post-sp-1')).toHaveTextContent('Facebook ও Instagram')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'নতুন পোস্ট' }))
    const composer = await screen.findByRole('dialog')
    expect(within(composer).getByRole('heading', { name: 'নতুন পোস্ট' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(composer))).toEqual([])
    await user.click(within(composer).getByRole('button', { name: 'এখনই পোস্ট করুন' }))
    expect(await within(composer).findByText('একটি ক্যাপশন লিখুন।')).toBeInTheDocument()
    await user.click(within(composer).getByRole('button', { name: 'বাতিল' }))

    await user.click(within(within(posts).getByTestId('social-post-sp-4')).getByRole('button', { name: 'এখনই পোস্ট করুন' }))
    const confirm = await screen.findByRole('alertdialog')
    expect(within(confirm).getByText('এটি এখনই Facebook-এ যাবে।')).toBeInTheDocument()
    await user.click(within(confirm).getByRole('button', { name: 'এখনই পোস্ট করুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['marketing.social.error.SOCIAL_NOT_CONNECTED']))
  })

  it('shows the tracking pixels in Bangla, and checks them in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    const tracking: TrackingSettings = {
      meta_pixel_id: null, meta_capi_enabled: false, meta_capi_token_set: false, meta_test_event_code: null, ga4_measurement_id: null, tiktok_pixel_id: null,
      head_code: null, body_code: null, capi_last_status: null, capi_last_error: null, capi_last_sent_at: null, can_edit_code: true,
    }
    mockApi({ 'GET /auth/me': ok(marketingManager()), 'GET /marketing/tracking': ok(tracking) })
    renderRoutes(routes, '/marketing/tracking')

    expect(await screen.findByRole('heading', { name: 'Meta (Facebook ও Instagram) পিক্সেল' })).toBeInTheDocument()
    expect(screen.getByTestId('capi-last')).toHaveTextContent('এখনো কোনো সার্ভার ইভেন্ট পাঠানো হয়নি।')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
    await user.type(screen.getByLabelText('পিক্সেল আইডি'), '12ab')
    await user.click(screen.getByRole('button', { name: 'ট্র্যাকিং সেটিংস সেভ করুন' }))
    expect(await screen.findByText(bn['marketing.tracking.pixelInvalid'])).toBeInTheDocument()
  })
})

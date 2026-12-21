import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { NewsletterCampaign } from '@/features/content/api'
import { campaign, marketingManager, stats } from '@/features/marketing/test-data'
import { branchPromotionManager, coupon, promotion, promotionManager, promotionRow, welcomePromotion } from '@/features/promotions/test-data'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** Module audit 13 (docs/audit/modules/marketing-audit.md): MK-01 and MK-02. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 3 } })

describe('MK-01: till promotions need access to every branch', () => {
  it('shows a till promotion read-only to a manager without every branch', async () => {
    mockApi({
      'GET /auth/me': ok(branchPromotionManager()),
      'GET /promotions/pr-2': ok(welcomePromotion({ channels: ['online', 'till'] })),
      'GET /promotions/pr-2/coupons': paged([coupon()]),
    })
    renderRoutes(routes, '/promotions/pr-2')

    expect(await screen.findByLabelText('Name')).toBeDisabled()
    expect(screen.getByText('This promotion applies at the till of every branch. Only someone with access to every branch can change it or its codes.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save promotion' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()

    await userEvent.setup().click(screen.getByRole('tab', { name: /Coupons/ }))
    expect(await screen.findByText('WELCOME50')).toBeInTheDocument()
    expect(screen.queryByLabelText('New code')).not.toBeInTheDocument()
  })

  it('lets the same manager edit an online promotion but not offer it at the till', async () => {
    mockApi({
      'GET /auth/me': ok(branchPromotionManager()),
      'GET /promotions/pr-1': ok(promotion({ channels: ['online'] })),
      'GET /promotions/pr-1/redemptions': paged([]),
    })
    renderRoutes(routes, '/promotions/pr-1')

    expect(await screen.findByLabelText('Name')).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Save promotion' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Online store' })).toBeEnabled()
    expect(screen.getByRole('checkbox', { name: 'Till' })).toBeDisabled()
    expect(screen.getByText('Only someone with access to every branch can offer promotions at the till.')).toBeInTheDocument()
    expect(screen.queryByText(/applies at the till of every branch/)).not.toBeInTheDocument()
  })

  it('leaves the till open to someone with every branch', async () => {
    mockApi({
      'GET /auth/me': ok(promotionManager()),
      'GET /promotions/pr-2': ok(welcomePromotion({ channels: ['till'] })),
      'GET /promotions/pr-2/coupons': paged([coupon()]),
    })
    renderRoutes(routes, '/promotions/pr-2')

    expect(await screen.findByLabelText('Name')).toBeEnabled()
    expect(screen.getByRole('checkbox', { name: 'Till' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Save promotion' })).toBeInTheDocument()
  })
})

describe('MK-02: lists keep their filters and Back returns to them', () => {
  it('promotions: filters come from the URL and the promotion page goes back to them', async () => {
    const user = userEvent.setup()
    const queries: URLSearchParams[] = []
    mockApi({
      'GET /auth/me': ok(promotionManager()),
      'GET /promotions': (_init, url) => {
        queries.push(url.searchParams)
        return paged([promotionRow()])
      },
      'GET /promotions/pr-1': ok(promotion()),
      'GET /promotions/pr-1/redemptions': paged([]),
    })
    renderRoutes(routes, '/promotions?q=juice&status=active&trigger=automatic&page=2')

    expect(await screen.findByLabelText('Search promotions')).toHaveValue('juice')
    const last = () => queries[queries.length - 1] ?? new URLSearchParams()
    await screen.findByRole('link', { name: 'Juice week' })
    expect([last().get('search'), last().get('status'), last().get('trigger'), last().get('page')]).toEqual(['juice', 'active', 'automatic', '2'])

    await user.click(screen.getByRole('link', { name: 'Juice week' }))
    expect(await screen.findByRole('link', { name: /All promotions/ })).toHaveAttribute('href', '/promotions?q=juice&status=active&trigger=automatic&page=2')
    // Switching tabs keeps the way back.
    await user.click(screen.getByRole('tab', { name: /Redemptions/ }))
    expect(screen.getByRole('link', { name: /All promotions/ })).toHaveAttribute('href', '/promotions?q=juice&status=active&trigger=automatic&page=2')
  })

  it('promotions: opened by URL, the back link is the plain list', async () => {
    mockApi({
      'GET /auth/me': ok(promotionManager()),
      'GET /promotions/pr-1': ok(promotion()),
      'GET /promotions/pr-1/redemptions': paged([]),
    })
    renderRoutes(routes, '/promotions/pr-1')

    expect(await screen.findByRole('link', { name: /All promotions/ })).toHaveAttribute('href', '/promotions')
  })

  it('campaigns: the search is in the URL and the campaign page goes back to the filtered list', async () => {
    const user = userEvent.setup()
    const searches: (string | null)[] = []
    mockApi({
      'GET /auth/me': ok(marketingManager()),
      'GET /marketing/stats': ok(stats()),
      'GET /marketing/campaigns': (_init, url) => {
        searches.push(url.searchParams.get('search'))
        return paged([campaign({ status: 'archived' })])
      },
      'GET /marketing/campaigns/cmp-1': ok(campaign({ status: 'archived' })),
      'GET /marketing/short-links': paged([]),
    })
    renderRoutes(routes, '/marketing/campaigns?status=archived&page=2&q=eid')

    expect(await screen.findByLabelText('Search campaigns')).toHaveValue('eid')
    const table = await screen.findByRole('table', { name: 'Campaigns' })
    expect(searches).toContain('eid')
    await user.click(await within(table).findByRole('link', { name: 'Eid sale 2026' }))
    const back = await screen.findByRole('link', { name: 'Back to campaigns' })
    expect(back).toHaveAttribute('href', '/marketing/campaigns?status=archived&page=2&q=eid')
  })

  it('newsletter: the page is in the URL and the campaign page goes back to it', async () => {
    const user = userEvent.setup()
    const pages: (string | null)[] = []
    const draft: NewsletterCampaign = {
      id: 'nc-1', subject: 'Eid offers', body: 'Hello', status: 'draft', recipients_count: 0, sent_count: 0, sent_at: null,
      created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z',
    }
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['cms.manage'] })),
      'GET /newsletter/campaigns': (_init, url) => {
        pages.push(url.searchParams.get('page'))
        return paged([draft])
      },
      'GET /newsletter/campaigns/nc-1': ok(draft),
      'GET /newsletter/subscribers/summary': ok({ confirmed: 5, pending: 0, unsubscribed: 0 }),
    })
    renderRoutes(routes, '/marketing/newsletter?page=3')

    await user.click(await screen.findByRole('link', { name: 'Eid offers' }))
    expect(pages[0]).toBe('3')
    expect(await screen.findByRole('link', { name: 'Back to newsletter campaigns' })).toHaveAttribute('href', '/marketing/newsletter?page=3')
  })
})

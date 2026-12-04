import { useEffect, useState } from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes, renderWithQuery } from '@/test/utils'
import type { BuilderComment } from '../collab/collab-api'
import { CommentsPanel } from '../collab/comments-panel'
import { threadNumbers } from '../collab/collab-model'
import type { CommentsUi } from '../collab/use-comments'
import { createTest, experimentsOf } from '../experiments/experiments-model'
import { InsightsPanel } from '../insights/insights-panel'
import { useInsights } from '../insights/use-insights'
import { detail, seedFullMode } from '../test-helpers'
import { VersionHistoryDialog } from './versions-panel'

/**
 * BN3c (FB6): the page builder's side panels in Bangla — comments, insights, version history and
 * A/B tests. Names, comments, version names and section labels are data; the fixtures keep them
 * free of English UI words.
 */

vi.setConfig({ testTimeout: 30_000 })

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: vi.fn(), info: vi.fn(), message: vi.fn(), warning: vi.fn() }) }
})

afterEach(() => resetAdminLocale())

const rima = { id: 'u-2', name: 'Rima Akter' }

const comment = (overrides: Partial<BuilderComment>): BuilderComment => ({
  id: 'c-1', number: 1, node_removed: false, node_id: 's_hero', anchor: null, body: 'দামটা বড় করে দিন', mentions: [], author: rima, parent_id: null,
  resolved_at: null, resolved_by: null, created_at: '2026-11-20T04:00:00Z', updated_at: null, edited_at: null, replies: [], can_edit: false, can_delete: true, ...overrides,
})

function commentsUi(threads: BuilderComment[]): CommentsUi {
  return {
    threads, numbers: threadNumbers(threads), loading: false, error: null, retry: () => {}, openCount: 1, resolvedCount: 1, open: true, setOpen: () => {},
    mode: false, setMode: () => {}, filter: 'open', setFilter: () => {}, activeId: null, setActiveId: () => {}, draft: { nodeId: null, anchor: null },
    startDraft: () => {}, cancelDraft: () => {}, refresh: async () => {},
  }
}

const INSIGHTS = {
  document: { id: 'doc-1', title: 'ঈদ অফার', kind: 'page', key: 'landing:eid' },
  from: '2026-11-01', to: '2026-11-03', device: null, timezone: 'Asia/Dhaka', currency: 'BDT',
  totals: {
    views: 1500, unique_visitors: 1240, avg_scroll: '64.20', clicks: 410, orders: 38, revenue: '45600.00', conversion: '3.06',
    scroll_reach: { 25: '90.00', 50: '72.00', 75: '40.00', 100: '20.00' },
    vitals: { lcp_p75: 3100, cls_p75: '0.050', inp_p75: null, rating: { lcp: 'needs_improvement', cls: 'good', inp: null }, samples: { lcp: 80, cls: 80, inp: 0 } },
  },
  daily: [
    { day: '2026-11-01', views: 400, unique_visitors: 350, orders: 10, revenue: '12000.00' },
    { day: '2026-11-02', views: 500, unique_visitors: 420, orders: 12, revenue: '14400.00' },
  ],
  sections: [
    { node_id: 's_hero', label: 'হিরো', type: 'section', views: 1400, view_rate: '93.33', clicks: 300, click_rate: '21.43', orders: 30, revenue: '36000.00', reach: '100.00', live: true },
    { node_id: 's_old', label: 'পুরোনো ব্যানার', type: 'section', views: 200, view_rate: '13.33', clicks: 10, click_rate: '5.00', orders: 0, revenue: '0.00', reach: '80.00', live: false },
  ],
  heat: { s_hero: [[17, 2, 120], [2, 18, 10]] },
  versions: [{ number: 3, published_at: '2026-11-02T04:00:00Z' }],
}

function InsightsHarness() {
  const insights = useInsights({ documentId: 'doc-1', available: true, timeZone: 'Asia/Dhaka' })
  const [device, setDevice] = useState<'desktop' | 'tablet' | 'mobile'>('desktop')
  const setOpen = insights.setOpen
  useEffect(() => setOpen(true), [setOpen])
  return (
    <InsightsPanel insights={insights} noun="পেজ" published timeZone="Asia/Dhaka" device={device} onDevice={setDevice} nameOf={(id) => (id === 's_hero' ? 'হিরো' : null)} onShowSection={() => {}} onClose={() => {}} />
  )
}

describe('page builder panels in Bangla (BN3c, FB6)', () => {
  it('comments: the panel, a thread and the new-comment box in Bangla', async () => {
    await setAdminLocale('bn')
    const threads = [comment({ replies: [comment({ id: 'c-2', number: null, parent_id: 'c-1', body: 'ঠিক আছে', author: null })] }), comment({ id: 'c-3', number: 2, resolved_at: '2026-11-20T05:00:00Z', resolved_by: rima })]
    renderWithQuery(<CommentsPanel ui={commentsUi(threads)} documentId="doc-1" labelOf={() => 'শিরোনাম: আজকের অফার'} onShowNode={() => {}} selection={null} timeZone="Asia/Dhaka" onClose={() => {}} />)

    const panel = screen.getByTestId('comments-panel')
    expect(within(panel).getByRole('heading', { name: 'মন্তব্য' })).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'খোলা (1)' })).toBeInTheDocument()
    expect(within(panel).getByText('পুরো পেজে নতুন মন্তব্য')).toBeInTheDocument()
    expect(within(panel).getByText('টিম ছেড়ে যাওয়া একজন')).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'মন্তব্য 1 সমাধান করুন' })).toBeInTheDocument()
    expect(within(panel).getByPlaceholderText(bn['builderPanels.comments.placeholder'])).toBeInTheDocument()
    expect(englishLeftovers(screenText(panel))).toEqual([])
  })

  it('insights: figures, sections and speed in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({ 'GET /storefront/builder/documents/doc-1/insights': ok(INSIGHTS) })
    renderWithQuery(<InsightsHarness />)

    const panel = screen.getByTestId('insights-panel')
    expect(await within(panel).findByTestId('insights-headline')).toHaveTextContent('1,240 জন এই পেজ দেখেছেন; 38 জন অর্ডার করেছেন (3.1')
    expect(within(panel).getByRole('heading', { name: 'বিশ্লেষণ' })).toBeInTheDocument()
    expect(within(panel).getByTestId('insights-orders')).toHaveTextContent('৳45,600.00')
    expect(within(panel).getByTestId('insights-section-s_old')).toHaveTextContent('সরানো সেকশন')
    expect(within(panel).getByTestId('vital-lcp')).toHaveTextContent('আরও ভালো হতে পারে')
    expect(englishLeftovers(screenText(panel))).toEqual([])
  })

  it('version history: versions, copies and activity in Bangla; a refused delete in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish'] })),
      'GET /storefront/builder/documents/doc-1/versions': ok([
        { id: 'cp-1', kind: 'checkpoint', number: null, name: 'ঈদের আগে', note: null, published_at: null, created_by: rima, created_at: '2026-11-14T08:00:00Z' },
        { id: 'v-2', kind: 'version', number: 2, name: null, note: null, published_at: '2026-11-13T08:00:00Z', created_by: null, created_at: '2026-11-13T08:00:00Z', via: 'review' },
      ]),
      'GET /storefront/builder/documents/doc-1/activity': ok([
        { id: 'a-1', at: '2026-11-15T09:40:00Z', user: rima, action: 'edited', summary: '', details: { saves: 12, started_at: '2026-11-15T09:10:00Z', ended_at: '2026-11-15T09:40:00Z' } },
      ]),
      'DELETE /storefront/builder/documents/doc-1/versions/cp-1': fail(409, 'VERSION_NOT_DELETABLE', 'Published versions are kept as the page\'s history and cannot be deleted.'),
    })
    renderWithQuery(<VersionHistoryDialog documentId="doc-1" open onOpenChange={() => {}} liveVersionId="v-2" liveUrl="https://shop.test/" canRestore onRestore={async () => {}} activity />)

    const dialog = await screen.findByRole('dialog', { name: 'সংস্করণের ইতিহাস' })
    const v2 = await within(dialog).findByTestId('version-2')
    expect(v2).toHaveTextContent('সংস্করণ 2')
    expect(v2).toHaveTextContent('চালু')
    expect(v2).toHaveTextContent('অনুমোদিত')
    expect(within(dialog).getByTestId('checkpoint-cp-1')).toHaveTextContent('সেভ করা কপি · পাবলিশ হয়নি')
    // The store address is a URL, not a UI word.
    expect(englishLeftovers(screenText(dialog))).toEqual([])

    await user.click(within(dialog).getByRole('button', { name: 'সেভ করা কপি “ঈদের আগে” মুছুন' }))
    const confirm = await screen.findByRole('alertdialog')
    await user.click(within(confirm).getByRole('button', { name: 'মুছুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.VERSION_NOT_DELETABLE']))

    await user.click(within(dialog).getByRole('tab', { name: 'কার্যকলাপ' }))
    const activity = await within(dialog).findByTestId('activity-list')
    expect(activity).toHaveTextContent(/খসড়া এডিট করেছেন \(12 বার সেভ/)
    expect(englishLeftovers(screenText(activity))).toEqual([])
  })

  it('A/B tests: a running test with its results in Bangla', async () => {
    await setAdminLocale('bn')
    seedFullMode()
    const user = userEvent.setup()
    const made = createTest(cloneSample(), 's_story', 'গল্প')!.content
    const content = { ...made, experiments: experimentsOf(made).map((e) => ({ ...e, status: 'running' as const, started_at: '2026-11-19T04:00:00Z' })) }
    const id = experimentsOf(content)[0]!.id
    const arm = (visitors: number, goal: number) => ({ visitors, views: visitors, goal_count: goal, rate: '0', orders: goal, revenue: '15000.00', add_to_carts: 0, clicks: 0, section_views: visitors })
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish'] })),
      'GET /storefront/builder/documents/doc-1': ok(detail(content, 3)),
      'GET /storefront/builder/documents': ok([{ ...detail(), content: undefined }]),
      'GET /storefront/builder/globals': ok([]),
      'GET /storefront/builder/templates': ok([]),
      'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
      'GET /storefront/builder/canvas-context': ok({ bootstrap: bootstrapFixture(), store_url: 'https://shop.test', locales: ['en'] }),
      'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
      'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
      'GET /storefront/fonts': ok({ fonts: [], limit: 4, max_bytes: 512000 }),
      [`GET /storefront/builder/documents/doc-1/experiments/${id}/results`]: ok({
        goal: 'orders', currency: 'BDT', timezone: 'Asia/Dhaka', arms: { A: arm(1200, 40), B: arm(1180, 48) }, lift: '23.40', probability_b_beats_a: '96.12',
        confidence: 'high', enough_data: true, recommendation: 'keep_b',
        daily: [{ day: '2026-11-17', A: { visitors: 600, goal_count: 18 }, B: { visitors: 590, goal_count: 22 } }],
      }),
    })
    renderRoutes(routes, '/storefront/builder/doc-1')
    await user.click(await screen.findByTestId('ab-tests-button'))
    const panel = await screen.findByTestId('ab-panel')

    expect(within(panel).getByRole('heading', { name: 'A/B টেস্ট' })).toBeInTheDocument()
    expect(within(panel).getByTestId('ab-status')).toHaveTextContent('চলছে')
    expect(await within(panel).findByTestId('ab-headline')).toHaveTextContent('সংস্করণ B-তে 23 % বেশি অর্ডার হচ্ছে — সংস্করণ B ভালো, এ ব্যাপারে 96')
    expect(within(panel).getByTestId('ab-recommendation')).toHaveTextContent('আমাদের পরামর্শ: সংস্করণ B রাখুন।')
    expect(within(panel).getByRole('table', { name: 'সংস্করণ অনুযায়ী ফলাফল' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(panel))).toEqual([])
  })
})

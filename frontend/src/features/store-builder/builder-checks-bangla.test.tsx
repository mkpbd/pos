import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import type { BuilderContent } from '@/storefront/builder/types'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { createTestQueryClient, fail, mockApi, ok, renderRoutes } from '@/test/utils'
import type { DocumentSummary } from './api'
import { ELEMENT_HINTS, GROUP_LABELS, localizeElements } from './catalogue'
import { CheckPanel } from './check-panel'
import { GROUP_TITLES } from './command-model'
import { kindInfo } from './document-kind'
import { MOTION_THEME_INFO } from './motion-themes'
import { checkCounts, countsText, runPageCheck } from './page-check'
import { speedSummary } from './page-check-speed'
import type { BuilderTemplate } from './templates/api'
import { TemplatesPanel } from './templates/templates-panel'
import type { PageCheck } from './use-page-check'

/**
 * BN3c (FB2): the page builder in Bangla — the page check, the Templates tab, the start screen and
 * the shared catalogue words. Page texts, template ids and store names in the fixtures are data
 * and free of English UI words.
 */

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: vi.fn(), info: vi.fn(), message: vi.fn() }) }
})

afterEach(() => {
  resetAdminLocale()
  toastError.mockReset()
})

const VIS = { desktop: true, tablet: true, mobile: true }
const node = (id: string, type: string, props: Record<string, unknown>) => ({ id, type, props, style: {}, visibility: VIS, hidden: false, schedule: null, translations: {} })
const section = (id: string, elements: unknown[]) => ({
  ...node(id, 'section', { layout: 'boxed', anchor: null }),
  columns: [{ id: `${id}c`, type: 'column', width: { base: 100 }, style: {}, elements }],
})
const CONTENT = {
  schema_version: 1,
  seo: { title: '', description: '', image: null, noindex: false, translations: {} },
  sections: [
    section('s1', [node('e1', 'heading', { text: '', level: 2, link: null }), node('e2', 'button', { label: 'মিষ্টি', link: { url: '' }, variant: 'primary', size: 'md', full_width: false })]),
    section('s2', [node('e3', 'image', { media_id: 'm1', alt: '', link: null, aspect: 'auto', fit: 'cover' })]),
    section('s3', []),
  ],
} as unknown as BuilderContent

describe('page builder in Bangla (BN3c, FB2)', () => {
  it('the page check and its panel speak Bangla; English stays as before', async () => {
    const input = { content: CONTENT, document: { kind: 'page', key: 'home' }, theme: null, media: {} }
    const english = runPageCheck(input)
    expect(english.find((i) => i.code === 'link_empty')?.message).toBe('A button in this button doesn’t lead anywhere yet.')
    expect(countsText(checkCounts(english))).toBe('1 error, 5 warnings')

    await setAdminLocale('bn')
    const issues = runPageCheck(input)
    expect(issues.map((i) => i.code)).toEqual(english.map((i) => i.code))
    expect(issues.find((i) => i.code === 'link_empty')?.message).toBe('এই বাটন-এর একটি বাটন এখনো কোথাও নিয়ে যায় না।')
    expect(issues.find((i) => i.code === 'missing_alt')?.fix?.label).toBe('বিবরণ দিন')
    const check: PageCheck = { issues, counts: checkCounts(issues), server: { status: 'failed', issues: [] }, runServer: () => Promise.resolve() }
    render(<CheckPanel check={check} labelOf={() => null} onShow={() => {}} onFix={() => {}} onClose={() => {}} />)
    const panel = screen.getByTestId('check-panel')
    expect(within(panel).getByRole('heading', { name: 'পেজ চেক' })).toBeInTheDocument()
    expect(screen.getByTestId('check-summary')).toHaveTextContent('1টি ভুল, 5টি সতর্কতা')
    expect(within(panel).getByRole('heading', { name: 'ভুল (1)' })).toBeInTheDocument()
    expect(within(panel).getByText('এই হেডিংয়ে কোনো লেখা নেই।')).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'আবার চেষ্টা করুন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(panel))).toEqual([])
    expect(speedSummary({ weight: { served: 2_500_000, estimated: 0 } as never })).toBe('ডাউনলোড প্রায় 2.4 MB।')
  })

  it('names elements, groups, kinds, command groups and motion themes in Bangla (getters, no reload)', async () => {
    const registry = localizeElements({ types: [{ type: 'heading', group: 'content', label: 'Heading', translatable: [], props: {}, children: null, allowed_in: ['page'] }], limits: {}, enums: {} })
    expect(registry.types[0]!.label).toBe('Heading')
    expect(ELEMENT_HINTS.heading).toBe('A title for a part of the page.')
    expect(kindInfo({ kind: 'header', key: 'header' }).noun).toBe('header')
    await setAdminLocale('bn')
    expect(registry.types[0]!.label).toBe('হেডিং')
    expect(ELEMENT_HINTS.heading).toBe('পেজের কোনো অংশের শিরোনাম।')
    expect(GROUP_LABELS.site).toBe('সাইটের অংশ')
    expect(GROUP_TITLES.add).toBe('এলিমেন্ট যোগ করুন')
    expect(MOTION_THEME_INFO.festive.name).toBe('উৎসবমুখর')
    expect(kindInfo({ kind: 'header', key: 'header' }).noun).toBe('হেডার')
    expect(kindInfo({ kind: 'zone', key: 'zone:listing.top' }).placement).toBe('শপ, ক্যাটাগরি, ব্র্যান্ড ও সার্চের পেজে পণ্যের গ্রিডের ওপরে।')
  })

  it('shows the Templates tab in Bangla: built-in names by id, own templates as typed, a refused delete in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    const tpl = (over: Partial<BuilderTemplate>): BuilderTemplate => ({ id: 'x', scope: 'section', preset: null, category: 'hero', name: 'x', description: null, thumbnail_url: null, allowed_in: ['page'], source: 'builtin', ...over })
    mockApi({
      'GET /storefront/builder/templates': ok([
        tpl({ id: 'vegan-hero-slider', preset: 'vegan', name: 'Farm-fresh hero slider', description: 'Two full-width slides with a headline and buttons, on photos of fresh produce and smoothie bowls.' }),
        tpl({ id: 'page-about', scope: 'page', category: 'about', name: 'About us', description: 'An introduction.' }),
        tpl({ id: 'own-1', source: 'mine', category: 'promo', name: 'মিষ্টির ব্যানার' }),
      ]),
      'DELETE /storefront/builder/templates/own-1': fail(422, 'TEMPLATE_NOT_ALLOWED', 'This template cannot be used here.'),
    })
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter>
          <TemplatesPanel context="page" currentPreset="vegan" inserter={{ insert: () => Promise.resolve(true), pendingId: null }} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const panel = await screen.findByTestId('templates-panel')
    expect(await within(panel).findAllByText('খামার-তাজা হিরো স্লাইডার')).not.toHaveLength(0)
    expect(within(panel).getAllByText('আমাদের সম্পর্কে')).not.toHaveLength(0)
    expect(within(panel).getAllByText('মিষ্টির ব্যানার')).not.toHaveLength(0)
    expect(within(panel).getByText('তাজা সবজি আর স্মুদি বোলের ছবির ওপর শিরোনাম ও বাটনসহ পুরো চওড়া দুটি স্লাইড।')).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'খামার-তাজা হিরো স্লাইডার বসান' })).toBeInTheDocument()
    // B23b: the Select primitive shows the chosen category (all); the categories are its options.
    expect(within(panel).getByRole('combobox', { name: 'ক্যাটাগরি' })).toHaveTextContent('সব ক্যাটাগরি')
    expect(englishLeftovers(screenText(panel))).toEqual([])
    await user.click(within(panel).getByRole('combobox', { name: 'ক্যাটাগরি' }))
    await user.click(screen.getByRole('option', { name: 'হিরো' }))
    expect(within(panel).getByRole('combobox', { name: 'ক্যাটাগরি' })).toHaveTextContent('হিরো')
    expect(within(panel).getAllByText('খামার-তাজা হিরো স্লাইডার')).not.toHaveLength(0)
    expect(within(panel).queryAllByText('মিষ্টির ব্যানার')).toHaveLength(0)
    await user.click(within(panel).getByRole('combobox', { name: 'ক্যাটাগরি' }))
    await user.click(screen.getByRole('option', { name: 'সব ক্যাটাগরি' }))

    // B23c: delete is in the own template's ⋯ menu.
    await user.click(within(panel).getByRole('button', { name: 'টেমপ্লেট মিষ্টির ব্যানার এর আরও অপশন' }))
    await user.click(await screen.findByRole('menuitem', { name: 'মুছুন…' }))
    const confirm = await screen.findByRole('alertdialog')
    await user.click(within(confirm).getByRole('button', { name: 'টেমপ্লেট মুছুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.TEMPLATE_NOT_ALLOWED']))
  })

  it('shows the start screen in Bangla with no English UI words, and a refused home page in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    const header: DocumentSummary = {
      id: 'd-header', kind: 'header', key: 'header', title: 'হেডার', schema_version: 1, draft_revision: 1, has_unpublished_changes: false, draft_updated_at: '2026-11-12T08:00:00+00:00',
      published: null, path: null, preview_url: null,
    }
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage'] })),
      'GET /storefront/builder/documents': ok([header]),
      'GET /storefront/builder/templates': ok([]),
      'GET /storefront/builder/globals': ok([]),
      'GET /storefront/theme/presets': ok([]),
      'GET /storefront/theme/draft': ok({ settings: { colors: {}, typography: {}, shape: {}, layout: { container_width: 1170, sticky_header: true }, footer: {}, announcement: {} }, draft_revision: 0, has_unpublished_changes: false, published: null, custom_css: null, has_custom_css: false }),
      'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
      'GET /demo-stores': ok([]),
      'POST /storefront/builder/documents': fail(409, 'DOCUMENT_EXISTS', 'The store already has a builder home page.'),
    })
    renderRoutes(routes, '/storefront/pages')
    const root = await screen.findByTestId('pages-screen')
    expect(within(root).getByRole('heading', { name: 'পেজ বিল্ডার' })).toBeInTheDocument()
    await within(root).findByRole('heading', { name: 'হেডার ও ফুটার', level: 2 })
    // Store addresses (/category/shirts, /search) are paths, not UI words.
    expect(englishLeftovers(screenText(root).replace(/\/[a-z-]+(?:\/[a-z-]+)?/g, ''))).toEqual([])

    await user.click(within(root).getByRole('button', { name: 'হোম পেজ শুরু করুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.DOCUMENT_EXISTS']))
  })
})

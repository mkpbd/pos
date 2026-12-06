import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { envelope, type CanvasMessage } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { CommandBox } from './command-box'
import { TIP_IDS, writeEase } from './easy/ease-store'
import { TIP_TEXT, TOUR_STEPS } from './easy/tour-steps'
import { buildElement } from './inspector/create-element'
import type { ElementsMetadata } from './inspector/types'
import { validateNode } from './inspector/validate'
import { startEditLocale } from './store'
import { detail } from './test-helpers'

/* B24a "Speak the shop's language": edit language, Bangla starting texts, Colours & fonts, Easy mode on laptops, tour words, command box. */

const registry: ElementsMetadata = { types: [...ELEMENT_REGISTRY], limits: {}, enums: {} }

const THEME_SETTINGS = {
  colors: bootstrapFixture().theme.colors,
  typography: { heading_font: 'baloo', body_font: 'poppins' },
  shape: { button_style: 'pill', card_radius: 12 },
  layout: { container_width: 1170, sticky_header: true, listing_columns: { desktop: 4, tablet: 3, mobile: 2 }, product: { gallery: 'left', thumbnails: 'bottom', sticky_summary: false, details: 'tabs' } },
  logo_media_id: null,
  favicon_media_id: null,
  announcement: { enabled: false, text: null, link: null, background: '#000000', foreground: '#ffffff', starts_at: null, ends_at: null },
  footer: { about: null, copyright: null, contact: { email: null, phone: null, address: null }, social: {}, payment_logo_media_ids: [] },
}

function mockEditor({ locales = ['en'], defaultLocale = 'en' }: { locales?: string[]; defaultLocale?: string } = {}) {
  const bootstrap = bootstrapFixture()
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish'] })),
    'GET /storefront/builder/documents/doc-1': ok(detail(cloneSample(), 3)),
    'GET /storefront/builder/globals': ok([]),
    'GET /storefront/builder/templates': ok([]),
    'GET /storefront/builder/elements': ok(registry),
    'GET /storefront/builder/canvas-context': ok({ bootstrap: { ...bootstrap, store: { ...bootstrap.store, locales, default_locale: defaultLocale } }, store_url: 'https://shop.test', locales }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    'POST /storefront/builder/documents/doc-1/check': ok({ issues: [] }),
    'GET /storefront/builder/documents/doc-1/comments': ok([]),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
    'GET /storefront/fonts': ok({ fonts: [], limit: 4, max_bytes: 512000 }),
    'GET /storefront/theme/presets': ok([]),
    'GET /storefront/theme/draft': ok({ settings: THEME_SETTINGS, draft_revision: 0, has_unpublished_changes: false, published: null, custom_css: null, has_custom_css: false }),
  })
}

async function openEditor() {
  renderRoutes(routes, '/storefront/builder/doc-1')
  const frame = (await screen.findByTitle(/Page canvas/)) as HTMLIFrameElement
  const fromCanvas = (data: CanvasMessage) =>
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: frame.contentWindow })))
  fromCanvas({ type: 'ready' })
  return { fromCanvas }
}

const toolbar = () => screen.getByRole('banner', { name: 'Editor toolbar' })
const rail = () => screen.getByRole('toolbar', { name: 'Panels' })

/** A laptop (≤ 1366 px) or a big screen, as `matchMedia` answers it. */
function screenWidth(width: number) {
  vi.stubGlobal('matchMedia', (query: string) => {
    const max = /max-width:\s*(\d+)px/.exec(query)
    return { matches: max ? width <= Number(max[1]) : false, media: query, onchange: null, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false }
  })
}

const seedEase = (easy: boolean) => writeEase('u-1', { easy, tourSeen: true, tips: [...TIP_IDS] })

afterEach(() => {
  resetAdminLocale()
  window.localStorage.clear()
})

describe('B24a edit language', () => {
  it('starts in Bangla only for a store whose main language is Bangla', () => {
    const context = (locales: string[], default_locale?: string) => ({ locales, bootstrap: { store: { default_locale } } })
    expect(startEditLocale(context(['en', 'bn'], 'bn'))).toBe('bn')
    expect(startEditLocale(context(['en', 'bn'], 'en'))).toBe('en')
    expect(startEditLocale(context(['en', 'bn']))).toBe('en')
    expect(startEditLocale(context(['en'], 'bn'))).toBe('en')
  })

  it('a Bangla-first store opens editing বাংলা with an Edit in chip on the toolbar that switches', async () => {
    const user = userEvent.setup()
    seedEase(false)
    mockEditor({ locales: ['en', 'bn'], defaultLocale: 'bn' })
    await openEditor()
    const chip = within(toolbar()).getByRole('group', { name: 'Edit in' })
    expect(chip).toHaveTextContent('Editing:')
    expect(within(chip).getByRole('button', { name: 'বাংলা' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(within(chip).getByRole('button', { name: 'English' }))
    expect(within(chip).getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(chip).getByRole('button', { name: 'বাংলা' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('an English-first store with Bangla opens editing English', async () => {
    seedEase(false)
    mockEditor({ locales: ['en', 'bn'], defaultLocale: 'en' })
    await openEditor()
    const chip = within(toolbar()).getByRole('group', { name: 'Edit in' })
    expect(within(chip).getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('an English-only store shows no language chip', async () => {
    seedEase(false)
    mockEditor()
    await openEditor()
    expect(within(toolbar()).queryByRole('group', { name: 'Edit in' })).toBeNull()
  })
})

describe('B24a starting texts in the editing language', () => {
  it('while editing Bangla a new element gets Bangla texts in translations.bn and keeps valid English base texts', () => {
    const heading = buildElement('heading', registry, new Set(), 'page', 'bn') as unknown as { props: { text: string }; translations: Record<string, Record<string, string>> }
    expect(heading.props.text).toBe('Your heading')
    expect(heading.translations.bn).toEqual({ text: 'আপনার শিরোনাম' })
    const button = buildElement('button', registry, new Set(), 'page', 'bn') as unknown as { props: { label: string }; translations: Record<string, Record<string, string>> }
    expect(button.translations.bn).toEqual({ label: 'এখনই কিনুন' })
    expect(button.props.label).toBe('Shop now')
    const text = buildElement('text', registry, new Set(), 'page', 'bn') as unknown as { translations: Record<string, Record<string, string>> }
    expect(text.translations.bn).toEqual({ html: '<p>এখানে কিছু লিখুন।</p>' })
    const cta = buildElement('cta', registry, new Set(), 'page', 'bn') as unknown as { translations: Record<string, Record<string, string>> }
    expect(cta.translations.bn).toEqual({ title: 'আজই অর্ডার করুন', 'primary.label': 'এখনই কিনুন' })
    for (const type of ['heading', 'text', 'button', 'cta', 'newsletter_form', 'quote', 'notice', 'icon_box', 'search_box']) {
      expect(validateNode(buildElement(type, registry, new Set(), 'page', 'bn')!)).toEqual([])
    }
  })

  it('while editing English (the default) nothing changes', () => {
    const heading = buildElement('heading', registry, new Set(), 'page') as unknown as { props: { text: string }; translations: Record<string, unknown> }
    expect(heading.props.text).toBe('Your heading')
    expect(heading.translations).toEqual({})
    expect((buildElement('button', registry, new Set(), 'page', 'en') as unknown as { translations: Record<string, unknown> }).translations).toEqual({})
    // Elements without a Bangla starting text stay as they were.
    expect((buildElement('spacer', registry, new Set(), 'page', 'bn') as unknown as { translations: Record<string, unknown> }).translations).toEqual({})
  })
})

describe('B24a Colours & fonts, Easy mode on a laptop', () => {
  it('the rail’s Colours & fonts opens the Site styles drawer', async () => {
    const user = userEvent.setup()
    seedEase(false)
    mockEditor()
    await openEditor()
    const button = within(rail()).getByRole('button', { name: 'Colours & fonts' })
    expect(button).toHaveAttribute('data-tour', 'styles')
    expect(button).not.toHaveAttribute('aria-pressed')
    await user.click(button)
    expect(await screen.findByTestId('site-styles-drawer')).toBeInTheDocument()
    // The left panel stays as it was.
    expect(within(rail()).getByRole('button', { name: 'Add' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('Easy mode at 1280 px opens in phone view with Templates in the left panel', async () => {
    screenWidth(1280)
    seedEase(true)
    mockEditor()
    await openEditor()
    await waitFor(() => expect(within(toolbar()).getByRole('button', { name: 'Mobile view' })).toHaveAttribute('aria-pressed', 'true'))
    expect(within(rail()).getByRole('button', { name: 'Templates' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('the person’s own choice wins: switching back to desktop stays', async () => {
    const user = userEvent.setup()
    screenWidth(1280)
    seedEase(true)
    mockEditor()
    await openEditor()
    const desktop = within(toolbar()).getByRole('button', { name: 'Desktop view' })
    await waitFor(() => expect(desktop).toHaveAttribute('aria-pressed', 'false'))
    await user.click(desktop)
    await user.click(within(rail()).getByRole('button', { name: 'Add' }))
    expect(desktop).toHaveAttribute('aria-pressed', 'true')
    expect(within(rail()).getByRole('button', { name: 'Add' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('not at 1600 px, and not in full mode', async () => {
    screenWidth(1600)
    seedEase(true)
    mockEditor()
    await openEditor()
    expect(within(toolbar()).getByRole('button', { name: 'Desktop view' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(rail()).getByRole('button', { name: 'Add' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('full mode at 1280 px opens as before', async () => {
    screenWidth(1280)
    seedEase(false)
    mockEditor()
    await openEditor()
    expect(within(toolbar()).getByRole('button', { name: 'Desktop view' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(rail()).getByRole('button', { name: 'Add' })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('B24a tour and tips words', () => {
  it('the edit-text step says double-click; Motion made way for Your colours & fonts', () => {
    const canvas = TOUR_STEPS.find((s) => s.target === 'canvas')!
    expect(canvas.en.body).toMatch(/^Double-click any heading or text/)
    expect(canvas.en.body).toMatch(/Edit text or Enter/)
    expect(canvas.bn.body).toMatch(/ডাবল-ক্লিক/)
    const styles = TOUR_STEPS.find((s) => s.target === 'styles')!
    expect(styles.en.title).toBe('Your colours & fonts')
    expect(styles.bn.title).toBe('আপনার রং ও ফন্ট')
    expect(TOUR_STEPS.some((s) => (s.target as string) === 'motion')).toBe(false)
  })

  it('uses সেকশন / এলিমেন্ট in Bangla, not অংশ / উপাদান', () => {
    const bangla = [...TOUR_STEPS.flatMap((s) => [s.bn.title, s.bn.body]), ...TIP_IDS.map((id) => TIP_TEXT[id].bn)].join(' ')
    expect(bangla).toMatch(/সেকশন/)
    expect(bangla).toMatch(/এলিমেন্ট/)
    expect(bangla).not.toMatch(/অংশ|উপাদান/)
  })
})

describe('B24a command box words', () => {
  it('speaks Bangla in a Bangla admin', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    render(<CommandBox open onOpenChange={() => undefined} items={[]} />)
    const input = await screen.findByRole('combobox', { name: 'এলিমেন্ট, পেজ বা কোনো কাজ খুঁজুন' })
    expect(input).toHaveAttribute('placeholder', 'এলিমেন্ট যোগ করুন, কিছুতে যান, পেজ খুলুন… (বাংলা বা English)')
    expect(screen.getByRole('listbox', { name: 'ফলাফল' })).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'খুঁজুন বা যেকোনো কাজ করুন' })).toBeInTheDocument()
    await user.type(input, 'xyz')
    expect(screen.getByText('“xyz”-এর সাথে কিছুই মেলেনি।')).toBeInTheDocument()
    expect(screen.getByText('↑ ↓ দিয়ে বাছুন · Enter চাপলে চলবে · Esc চাপলে বন্ধ')).toBeInTheDocument()
  })

  it('keeps its English words in an English admin', async () => {
    const user = userEvent.setup()
    render(<CommandBox open onOpenChange={() => undefined} items={[]} />)
    const input = await screen.findByRole('combobox', { name: 'Find an element, a page or an action' })
    expect(input).toHaveAttribute('placeholder', 'Add an element, go to something, open a page… (English or বাংলা)')
    await user.type(input, 'xyz')
    expect(screen.getByText('Nothing matches “xyz”.')).toBeInTheDocument()
    expect(screen.getByText('↑ ↓ to choose · Enter to run · Esc to close')).toBeInTheDocument()
  })
})

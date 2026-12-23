import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample, IMAGE_MEDIA_ID, sampleBanner } from '@/storefront/builder/test-payload'
import type { BuilderContent, Element, Section } from '@/storefront/builder/types'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { detail } from '../test-helpers'
import { moveBy, setHidden } from '../tree'
import { entryValue, htmlToPlain, plainToHtml, quickParts } from './quick-model'

/* B24d: the page builder's quick editor on a phone (375 px). */

const uploads = vi.hoisted(() => ({ uploadPicture: vi.fn() }))
vi.mock('../media-upload', async (importOriginal) => ({ ...(await importOriginal<typeof import('../media-upload')>()), uploadPicture: uploads.uploadPicture }))
const toasts = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn() }))
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, ...toasts }) }
})

type Listener = () => void

/** A controllable matchMedia: `width` decides `(max-width: …px)`. */
function fakeScreen(initialWidth: number) {
  let width = initialWidth
  const listeners = new Set<Listener>()
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      const max = /max-width:\s*([\d.]+)px/.exec(query)
      const min = /min-width:\s*([\d.]+)px/.exec(query)
      return max ? width <= Number(max[1]) : min ? width >= Number(min[1]) : false
    },
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: (_: string, l: Listener) => listeners.add(l),
    removeEventListener: (_: string, l: Listener) => listeners.delete(l),
    dispatchEvent: () => false,
  }))
  return {
    resize(next: number) {
      width = next
      act(() => listeners.forEach((l) => l()))
    },
  }
}

const original = window.matchMedia
afterEach(() => {
  window.matchMedia = original
})
beforeEach(() => {
  window.localStorage.clear()
  uploads.uploadPicture.mockReset()
})

const PUBLISH = ['storefront.view', 'storefront.manage', 'storefront.publish']
const EDIT_ONLY = ['storefront.view', 'storefront.manage']
const DOC = '/storefront/builder/documents/doc-1'

const BANNER = {
  id: sampleBanner.id,
  placement: 'hero',
  name: 'Farm boxes',
  kicker: null,
  title: 'Farm boxes are back',
  subtitle: null,
  link_url: '/shop',
  button_label: 'Order a box',
  secondary_link_url: null,
  secondary_button_label: null,
  desktop_media_id: 'm-hero',
  mobile_media_id: null,
  text_color: '#ffffff',
  text_position: 'left',
  starts_at: null,
  ends_at: null,
  is_active: true,
  is_live: true,
  state: 'live',
  sort_order: 1,
  updated_at: null,
  translations: {},
}

function presence(lock: { id: string; name: string } | null) {
  return {
    viewers: [],
    lock: lock ? { user: lock, acquired_at: '2026-12-06T08:00:00Z', expires_at: '2099-01-01T00:00:00Z' } : { user: { id: 'u-1', name: 'Rahim Uddin' }, acquired_at: null, expires_at: null },
    mine: lock === null,
    draft_revision: 3,
    comments: { open: 0, updated_at: null },
  }
}

type Options = { permissions?: string[]; content?: BuilderContent; locales?: string[]; bnFirst?: boolean; lock?: { id: string; name: string } | null; extra?: Parameters<typeof mockApi>[0] }

function mockQuick(options: Options = {}) {
  const saves: BuilderContent[] = []
  const bootstrap = bootstrapFixture()
  const fetchMock = mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: options.permissions ?? PUBLISH })),
    [`GET ${DOC}`]: ok(detail(options.content ?? cloneSample(), 3)),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({
      bootstrap: { ...bootstrap, store: { ...bootstrap.store, default_locale: options.bnFirst ? 'bn' : 'en' } },
      store_url: 'https://shop.test',
      locales: options.locales ?? ['en'],
    }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: { [IMAGE_MEDIA_ID]: { url: 'https://cdn.test/veg.jpg', srcset: '', width: 1600, height: 1200, alt: null }, 'm-hero': { url: 'https://cdn.test/hero.jpg', srcset: '', width: 1600, height: 600, alt: null } }, errors: {} }),
    [`POST ${DOC}/presence`]: ok(presence(options.lock ?? null)),
    [`DELETE ${DOC}/presence`]: { status: 204 },
    [`PUT ${DOC}/draft`]: (init) => {
      const body = JSON.parse(String(init.body)) as { revision: number; content: BuilderContent }
      saves.push(body.content)
      return ok(detail(body.content, body.revision + 1))
    },
    'GET /storefront/banners': ok([BANNER]),
    'GET /storefront/theme/draft': ok({ settings: {}, draft_revision: 1, has_unpublished_changes: false, published: null, custom_css: null, has_custom_css: false }),
    'GET /storefront/builder/documents': ok([]),
    'GET /storefront/builder/globals': ok([{ ...detail(), id: 'g-1', kind: 'global', key: 'global:g-1', title: 'Eid strip', content: undefined, context: 'page', usage_count: 2, used_in: [], published: null, has_unpublished_changes: false }]),
    [`POST ${DOC}/check`]: ok({ issues: [] }),
    ...options.extra,
  })
  return { fetchMock, saves }
}

const posts = (fetchMock: ReturnType<typeof mockApi>) =>
  fetchMock.mock.calls
    .filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST')
    .map(([input, init]) => ({ path: new URL(String(input), 'http://localhost').pathname.replace(/^\/api\/v1/, ''), body: (init as RequestInit).body ? JSON.parse(String((init as RequestInit).body)) : null }))

async function openQuick() {
  fakeScreen(375)
  renderRoutes(routes, '/storefront/builder/doc-1')
  return screen.findByTestId('quick-editor', {}, { timeout: 5000 })
}

const row = (name: RegExp) => screen.findByRole('button', { name })
/** Waits for the autosave (1.5 s after the last change). */
const lastSave = async (saves: BuilderContent[], count = 1) => {
  await waitFor(() => expect(saves.length).toBeGreaterThanOrEqual(count), { timeout: 4000 })
  return saves[saves.length - 1]!
}

describe('quick editor model', () => {
  it('turns rich text into plain lines and back', () => {
    expect(htmlToPlain('<p>Small &amp; <strong>fresh</strong></p><p>Line one<br>two</p>')).toBe('Small & fresh\n\nLine one\ntwo')
    expect(plainToHtml('Small & fresh\n\nLine one\ntwo')).toBe('<p>Small &amp; fresh</p><p>Line one<br>two</p>')
  })

  it('lists texts, pictures, banners and computer-only elements of a section', () => {
    const sample = cloneSample()
    const story = sample.sections.find((s) => s.id === 's_story') as Section
    story.columns[0]!.elements.push({ id: 'e_html', type: 'custom_html', props: { html: '<b>x</b>' }, style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} } as unknown as Element)
    const parts = quickParts(story)
    expect(parts.map((p) => `${p.kind}:${p.element.id}`)).toEqual(expect.arrayContaining(['texts:e_heading', 'texts:e_text', 'texts:e_button', 'texts:e_image', 'computer:e_html']))
    expect(parts.find((p) => p.element.id === 'e_image')).toMatchObject({ picture: true })
    const hero = quickParts(sample.sections.find((s) => s.id === 's_hero') as Section)
    expect(hero).toEqual([expect.objectContaining({ kind: 'banners', bannerIds: [sampleBanner.id] })])
    const heading = parts.find((p) => p.element.id === 'e_heading')!
    if (heading.kind !== 'texts') throw new Error('texts')
    expect(entryValue(heading.element, heading.entries[0]!, 'bn')).toBe('প্রতিদিন সকালে তাজা তৈরি')
  })
})

describe('quick editor on a phone (B24d)', () => {
  it('lists the sections with their labels and badges', async () => {
    const content = cloneSample()
    const story = content.sections.find((s) => s.id === 's_story') as Section
    story.visibility = { desktop: false, tablet: false, mobile: true }
    story.schedule = { starts_at: null, ends_at: '2026-12-31T18:00:00Z' }
    mockQuick({ content })
    await openQuick()
    const list = screen.getByRole('list', { name: 'Sections' })
    const rows = within(list).getAllByTestId('quick-row')
    expect(rows).toHaveLength(content.sections.length)
    const storyRow = within(list).getByRole('button', { name: /Heading: Made fresh every morning/ })
    expect(within(storyRow).getByText('Phones only')).toBeInTheDocument()
    expect(within(storyRow).getByText(/^Until /)).toBeInTheDocument()
    expect(within(within(list).getByRole('button', { name: /Draft note/ })).getByText('Hidden')).toBeInTheDocument()
    // A thumbnail from the section's own picture.
    await waitFor(() => expect(storyRow.querySelector('img')).toHaveAttribute('src', 'https://cdn.test/veg.jpg'))
    expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument()
  })

  it('hide and move write the same changes as the desktop commands, one undo step each', async () => {
    const user = userEvent.setup()
    const { saves } = mockQuick()
    await openQuick()
    await user.click(await row(/Heading: Made fresh every morning/))
    const sheet = await screen.findByTestId('quick-sheet')
    await user.click(within(sheet).getByRole('button', { name: 'Hide from shoppers' }))
    expect(await lastSave(saves)).toEqual(setHidden(cloneSample(), 's_story', true))

    await user.click(within(sheet).getByRole('button', { name: 'Move down' }))
    expect(await lastSave(saves, 2)).toEqual(moveBy(setHidden(cloneSample(), 's_story', true), 's_story', 1))

    await user.click(within(sheet).getByRole('button', { name: 'Close' }))
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await lastSave(saves, 3)).toEqual(setHidden(cloneSample(), 's_story', true))
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Redo' })).toBeEnabled()
  }, 15_000)

  it('a text edit lands in Bangla or the base text by the Edit-in language', async () => {
    const user = userEvent.setup()
    const { saves } = mockQuick({ locales: ['en', 'bn'], bnFirst: true })
    await openQuick()
    // B24a: a Bangla-first store starts editing Bangla.
    expect(within(screen.getByTestId('edit-locale')).getByRole('button', { name: 'বাংলা' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(await row(/Heading: Made fresh every morning/))
    await user.click(within(await screen.findByTestId('quick-sheet')).getByRole('button', { name: 'Edit texts and pictures' }))
    const bn = screen.getByDisplayValue('প্রতিদিন সকালে তাজা তৈরি')
    await user.clear(bn)
    await user.type(bn, 'আজকের তাজা খাবার')
    await user.tab()
    let saved = await lastSave(saves)
    const heading = (s: BuilderContent) => (s.sections.find((x) => x.id === 's_story') as Section).columns[0]!.elements.find((e) => e.id === 'e_heading')!
    expect(heading(saved).translations.bn?.text).toBe('আজকের তাজা খাবার')
    expect((heading(saved).props as { text: string }).text).toBe('Made fresh every morning')

    await user.click(screen.getByRole('button', { name: 'Close' }))
    await user.click(within(screen.getByTestId('edit-locale')).getByRole('button', { name: 'English' }))
    await user.click(await row(/Heading: Made fresh every morning/))
    await user.click(within(await screen.findByTestId('quick-sheet')).getByRole('button', { name: 'Edit texts and pictures' }))
    const en = screen.getByDisplayValue('Made fresh every morning')
    await user.clear(en)
    await user.type(en, 'Baked today')
    await user.tab()
    saved = await lastSave(saves, 2)
    expect((heading(saved).props as { text: string }).text).toBe('Baked today')
    expect(heading(saved).translations.bn?.text).toBe('আজকের তাজা খাবার')
  }, 20_000)

  it('a picture from the phone is uploaded and set on the image', async () => {
    const user = userEvent.setup()
    uploads.uploadPicture.mockResolvedValue({ id: 'm-new', url: 'https://cdn.test/new.jpg', srcset: '', width: 800, height: 600, alt: 'Basket', focal: null })
    const { saves } = mockQuick()
    await openQuick()
    await user.click(await row(/Heading: Made fresh every morning/))
    await user.click(within(await screen.findByTestId('quick-sheet')).getByRole('button', { name: 'Edit texts and pictures' }))
    const gallery = screen.getByLabelText('Picture: Choose a picture')
    expect(gallery).toHaveAttribute('accept', 'image/*')
    expect(gallery).not.toHaveAttribute('capture')
    expect(screen.getByLabelText('Picture: Take a photo')).toHaveAttribute('capture', 'environment')
    await user.upload(gallery, new File(['x'], 'basket.jpg', { type: 'image/jpeg' }))
    expect(uploads.uploadPicture).toHaveBeenCalledTimes(1)
    const saved = await lastSave(saves)
    const image = (saved.sections.find((s) => s.id === 's_story') as Section).columns.flatMap((c) => c.elements).find((e) => e.id === 'e_image')!
    expect((image.props as { media_id: string }).media_id).toBe('m-new')
  }, 15_000)

  it('a banner headline saves through the page banner edit', async () => {
    const user = userEvent.setup()
    const { fetchMock } = mockQuick({ extra: { [`POST ${DOC}/banners/${sampleBanner.id}`]: ok({ banner: { ...BANNER, title: 'Winter boxes' }, replaced: null }) } })
    await openQuick()
    const hero = screen.getAllByTestId('quick-row').find((r) => r.getAttribute('data-section-id') === 's_hero')!
    await user.click(hero)
    await user.click(within(await screen.findByTestId('quick-sheet')).getByRole('button', { name: 'Edit texts and pictures' }))
    const headline = await screen.findByDisplayValue('Farm boxes are back')
    await user.clear(headline)
    await user.type(headline, 'Winter boxes{Enter}')
    await waitFor(() => expect(posts(fetchMock).find((p) => p.path === `${DOC}/banners/${sampleBanner.id}`)?.body).toEqual({ title: 'Winter boxes' }))
    expect(screen.getByText('Banner picture')).toBeInTheDocument()
  })

  it('global sections and complex elements are read-only', async () => {
    const user = userEvent.setup()
    const content = cloneSample()
    content.sections.push({ id: 's_glob', type: 'global_section', ref: 'g-1', hidden: false, schedule: null } as never)
    const story = content.sections.find((s) => s.id === 's_story') as Section
    story.columns[0]!.elements.push({ id: 'e_html', type: 'custom_html', props: { html: '<b>x</b>' }, style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} } as unknown as Element)
    mockQuick({ content })
    await openQuick()
    const global = screen.getAllByTestId('quick-row').find((r) => r.getAttribute('data-section-id') === 's_glob')!
    expect(global.tagName).not.toBe('BUTTON')
    expect(within(global).getByText('Shows on several pages — edit it on a computer.')).toBeInTheDocument()
    expect(await within(global).findByText('Eid strip')).toBeInTheDocument()

    await user.click(await row(/Heading: Made fresh every morning/))
    await user.click(within(await screen.findByTestId('quick-sheet')).getByRole('button', { name: 'Edit texts and pictures' }))
    const html = screen.getByTestId('quick-computer-only')
    expect(within(html).getByText('Edit on a computer')).toBeInTheDocument()
    expect(within(html).queryByRole('textbox')).toBeNull()
  })

  it('Publish shows the page check and calls the publish API', async () => {
    const user = userEvent.setup()
    const { fetchMock } = mockQuick({ extra: { [`POST ${DOC}/publish`]: ok({ ...detail(cloneSample(), 4), published: { version_id: 'v-9', number: 9, published_at: '2026-12-06T08:00:00Z' } }) } })
    await openQuick()
    await user.click(screen.getByRole('button', { name: 'Publish' }))
    const dialog = await screen.findByRole('dialog', { name: 'Publish this page?' })
    expect(within(dialog).getByTestId('publish-check')).toBeInTheDocument()
    await waitFor(() => expect(posts(fetchMock).some((p) => p.path === `${DOC}/check`)).toBe(true))
    await user.click(within(dialog).getByRole('button', { name: /^Publish/ }))
    await waitFor(() => expect(posts(fetchMock).some((p) => p.path === `${DOC}/publish`)).toBe(true))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Publish this page?' })).toBeNull())
  })

  it('G7: after publishing it warns, like the desktop, about a global section that is not published', async () => {
    const user = userEvent.setup()
    const content = cloneSample()
    content.sections.push({ id: 's_glob', type: 'global_section', ref: 'g-1', hidden: false, schedule: null } as never)
    mockQuick({ content, extra: { [`POST ${DOC}/publish`]: ok({ ...detail(content, 4), published: { version_id: 'v-9', number: 9, published_at: '2026-12-06T08:00:00Z' } }) } })
    await openQuick()
    await user.click(screen.getByRole('button', { name: 'Publish' }))
    const dialog = await screen.findByRole('dialog', { name: 'Publish this page?' })
    toasts.warning.mockReset()
    await user.click(within(dialog).getByRole('button', { name: /^Publish/ }))
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('Published — version 9 is live.'))
    expect(toasts.warning).toHaveBeenCalledWith(expect.stringMatching(/^“Eid strip” isn’t published yet/))
  })

  it('people who may not publish submit the page for review', async () => {
    const user = userEvent.setup()
    const { fetchMock } = mockQuick({ permissions: EDIT_ONLY, extra: { [`POST ${DOC}/reviews`]: ok({ id: 'rev-1', status: 'pending', note: null, comment: null, submitted_by: null, submitted_at: null }) } })
    await openQuick()
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Submit for review' }))
    const dialog = await screen.findByRole('dialog', { name: 'Submit this page for review?' })
    await user.click(within(dialog).getByRole('button', { name: /Submit/ }))
    await waitFor(() => expect(posts(fetchMock).some((p) => p.path === `${DOC}/reviews`)).toBe(true))
    expect(posts(fetchMock).some((p) => p.path === `${DOC}/publish`)).toBe(false)
  })

  it('says so when another device holds the page, and nothing can be changed', async () => {
    const user = userEvent.setup()
    const { saves } = mockQuick({ lock: { id: 'u-2', name: 'Rima Akter' } })
    await openQuick()
    expect(await screen.findByText('Rima Akter is editing this page.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled()
    await user.click(await row(/Heading: Made fresh every morning/))
    await user.click(within(await screen.findByTestId('quick-sheet')).getByRole('button', { name: 'Hide from shoppers' }))
    await new Promise((resolve) => setTimeout(resolve, 1800))
    expect(saves).toHaveLength(0)
  }, 10_000)
})

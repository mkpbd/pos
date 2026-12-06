import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import type { Banner } from '@/features/storefront/api'
import { envelope, type CanvasMessage } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { clearBannerEditRequest } from './banner-refs'
import { detail } from './test-helpers'

/*
 * B24c hero banners behave like pictures: a photo dropped on a slide becomes that banner's picture
 * (through the page's copy-on-write banner edit, never the section background), a double-click
 * opens the banner's form, and the Content tab edits each banner's headline / button text — in
 * Bangla while editing Bangla.
 */

const toasts = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, ...toasts }) }
})
const upload = vi.hoisted(() => vi.fn())
vi.mock('./media-upload', async (importOriginal) => ({ ...(await importOriginal<typeof import('./media-upload')>()), uploadPicture: upload }))

const MEN = '01a1c9d9-0000-7000-8000-000000000001'
const UPLOADED = '0190a1c9-0000-7000-8000-0000000000f1'
const page = { pagination: { current_page: 1, per_page: 100, total: 0, last_page: 1 } }

beforeEach(() => {
  Object.values(toasts).forEach((fn) => fn.mockReset())
  upload.mockReset()
  upload.mockResolvedValue({ id: UPLOADED, url: '/storage/media/eid.png', srcset: '', width: 1600, height: 600, alt: 'Eid', mime_type: 'image/png' })
  clearBannerEditRequest()
})

const banner = (patch: Partial<Banner> = {}): Banner => ({
  id: MEN, placement: 'hero_slider', name: 'Men', kicker: null, title: 'Men title', subtitle: null, link_url: '/shop', button_label: 'Shop now', secondary_link_url: null, secondary_button_label: null,
  desktop_media_id: '01a1c9d9-0000-7000-8000-0000000000a1', mobile_media_id: null, text_color: '#ffffff', text_position: 'left', starts_at: null, ends_at: null,
  is_active: true, is_live: true, state: 'live', sort_order: 0, updated_at: null, ...patch,
})

function mockEditor({ record = banner(), locales = ['en'], defaultLocale = 'en' }: { record?: Banner; locales?: string[]; defaultLocale?: string } = {}) {
  const edits: Record<string, unknown>[] = []
  const puts: unknown[] = []
  const bootstrap = bootstrapFixture()
  let current = record
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish', 'media.manage'] })),
    'GET /storefront/builder/documents/doc-1': ok(detail(cloneSample(), 3)),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({ bootstrap: { ...bootstrap, store: { ...bootstrap.store, locales, default_locale: defaultLocale } }, store_url: 'https://shop.test', locales }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
    'GET /storefront/fonts': ok({ fonts: [], limit: 4, max_bytes: 512000 }),
    'GET /storefront/banners': () => ok([current]),
    'GET /media': ok([], page),
    [`POST /storefront/builder/documents/doc-1/banners/${MEN}`]: (init) => {
      const input = JSON.parse(String(init.body)) as Record<string, unknown>
      edits.push(input)
      current = { ...current, ...(input as Partial<Banner>) }
      return ok({ banner: current, replaced: null })
    },
    'PUT /storefront/builder/documents/doc-1/draft': (init) => {
      const body = JSON.parse(String(init.body)) as { revision: number; content: unknown }
      puts.push(body.content)
      return ok(detail(cloneSample(), body.revision + 1))
    },
  })
  return { edits, puts }
}

async function openEditor() {
  const user = userEvent.setup()
  renderRoutes(routes, '/storefront/builder/doc-1')
  const frame = (await screen.findByTitle(/Page canvas/)) as HTMLIFrameElement
  const fromCanvas = (data: CanvasMessage) =>
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: frame.contentWindow })))
  const undo = within(screen.getByRole('banner', { name: 'Editor toolbar' })).getByRole('button', { name: 'Undo' })
  return { user, fromCanvas, undo }
}

const png = (name: string) => new File(['png'], name, { type: 'image/png' })
const inspector = () => screen.getByRole('complementary', { name: 'Inspector' })

async function selectSlider(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Layers' }))
  await user.click(within(screen.getByRole('tree', { name: 'Page layers' })).getByRole('button', { name: /^Hero slider/ }))
  return within(inspector()).findByRole('group', { name: 'Banner texts' })
}

describe('B24c hero banners behave like pictures', () => {
  it('a photo dropped on a slide becomes that banner’s desktop picture — the page (and its section background) is untouched', async () => {
    const { edits, puts } = mockEditor()
    const { fromCanvas, undo } = await openEditor()
    fromCanvas({ type: 'drop-files', target: { node_id: 'e_slider', kind: 'banner', banner_id: MEN }, files: [png('eid.png'), png('more.png')] })
    await waitFor(() => expect(edits).toEqual([{ desktop_media_id: UPLOADED }]))
    expect(upload).toHaveBeenCalledTimes(1)
    expect(toasts.info).toHaveBeenCalledWith('A banner takes one picture: the first one is used.')
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith(expect.stringMatching(/^Banner picture replaced\. The banner is saved at once/)))
    // Nothing changed in the draft: no undo step, no save.
    expect(undo).toBeDisabled()
    expect(puts).toEqual([])
  })

  it('in phone view a banner with its own phone picture gets the new phone picture', async () => {
    const { edits } = mockEditor({ record: banner({ mobile_media_id: '01a1c9d9-0000-7000-8000-0000000000a2' }) })
    const { user, fromCanvas } = await openEditor()
    await user.click(screen.getByRole('button', { name: 'Mobile view' }))
    fromCanvas({ type: 'drop-files', target: { node_id: 'e_slider', kind: 'banner', banner_id: MEN }, files: [png('eid-phone.png')] })
    await waitFor(() => expect(edits).toEqual([{ mobile_media_id: UPLOADED }]))
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith(expect.stringMatching(/phone picture was replaced/)))
  })

  it('a double-click on a slide opens that banner’s form', async () => {
    mockEditor()
    const { fromCanvas } = await openEditor()
    fromCanvas({ type: 'banner-edit', id: 'e_slider', banner_id: MEN })
    const dialog = await screen.findByRole('dialog', { name: 'Edit banner' })
    expect(within(dialog).getByRole('textbox', { name: 'Headline' })).toHaveValue('Men title')
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Men')
  })

  it('the Content tab edits each banner’s headline and button text, saved to the banner', async () => {
    const { edits } = mockEditor()
    const { user, undo } = await openEditor()
    const texts = await selectSlider(user)
    const headline = within(texts).getByRole('textbox', { name: 'Headline' })
    expect(headline).toHaveValue('Men title')
    await user.clear(headline)
    await user.type(headline, 'Big Eid sale{Enter}')
    await waitFor(() => expect(edits).toEqual([{ title: 'Big Eid sale' }]))
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('Banner updated'))
    const label = within(texts).getByRole('textbox', { name: 'Button label' })
    await user.clear(label)
    await user.type(label, 'Buy now')
    await user.tab()
    await waitFor(() => expect(edits.at(-1)).toEqual({ button_label: 'Buy now' }))
    // Banners are records: the page itself has no undo step.
    expect(undo).toBeDisabled()
  })

  it('while editing Bangla the fields are the banners’ Bangla texts', async () => {
    const { edits } = mockEditor({ record: banner({ translations: { bn: { title: 'পুরুষদের' } } }), locales: ['en', 'bn'], defaultLocale: 'bn' })
    const { user } = await openEditor()
    const texts = await selectSlider(user)
    expect(texts).toHaveTextContent('You are editing in Bangla')
    const headline = within(texts).getByRole('textbox', { name: 'Headline in Bangla' })
    expect(headline).toHaveValue('পুরুষদের')
    await user.clear(headline)
    await user.type(headline, 'ঈদ অফার')
    await user.tab()
    await waitFor(() => expect(edits).toEqual([{ translations: { bn: { title: 'ঈদ অফার' } } }]))
  })
})

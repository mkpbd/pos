import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { setAdminLocale, resetAdminLocale } from '@/i18n/runtime'
import { envelope, type CanvasMessage } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { clearClipboardMemory } from './clipboard'
import { detail, seedFullMode } from './test-helpers'

/* R22 (G30): an unavailable Paste style says why, as the menus' other unavailable items do. */

function mockEditor() {
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish'] })),
    'GET /storefront/builder/documents/doc-1': ok(detail(cloneSample(), 3)),
    'GET /storefront/builder/documents': ok([{ ...detail(), content: undefined }]),
    'GET /storefront/builder/globals': ok([]),
    'GET /storefront/builder/templates': ok([]),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({ bootstrap: bootstrapFixture(), store_url: 'https://shop.test', locales: ['en'] }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
    'GET /storefront/fonts': ok({ fonts: [], limit: 4, max_bytes: 512000 }),
    'PUT /storefront/builder/documents/doc-1/draft': (init) => ok(detail(JSON.parse(String(init.body)).content, 4)),
  })
}

async function openEditor() {
  const user = userEvent.setup()
  renderRoutes(routes, '/storefront/builder/doc-1')
  const frame = (await screen.findByTestId('builder-canvas')) as HTMLIFrameElement
  vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
  const fromCanvas = (data: CanvasMessage) =>
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: frame.contentWindow })))
  fromCanvas({ type: 'ready' })
  fromCanvas({
    type: 'rects',
    nodes: { e_heading: { x: 20, y: 320, w: 500, h: 40 }, e_text: { x: 20, y: 370, w: 500, h: 80 }, e_button: { x: 20, y: 460, w: 200, h: 40 } },
    scrollY: 0,
    height: 2000,
    viewport: { w: 1366, h: 900 },
  })
  await user.click(screen.getByRole('button', { name: /^(Layers|লেয়ার)/ }))
  await screen.findByRole('tree')
  return { user, fromCanvas }
}

/** The Layers row's ⋯ menu of `id`. */
async function rowMenu(user: ReturnType<typeof userEvent.setup>, id: string) {
  await user.click(within(screen.getByTestId(`layer-${id}`)).getAllByRole('button').at(-1)!)
  return screen.findByRole('menu')
}

beforeEach(() => {
  seedFullMode()
  clearClipboardMemory()
  window.localStorage.clear()
  seedFullMode()
})
afterEach(() => resetAdminLocale())

describe('store builder editor (R22 Paste style says why)', () => {
  it('nothing copied yet: Paste style is off and says to copy a style first', async () => {
    mockEditor()
    const { user } = await openEditor()
    const menu = await rowMenu(user, 'e_text')
    const paste = within(menu).getByRole('menuitem', { name: /^Paste style/ })
    expect(paste).toHaveAttribute('aria-disabled', 'true')
    expect(paste).toHaveTextContent('Copy the style of something first.')
  })

  it('a style of another kind: says what it came from; a matching one pastes with no note', async () => {
    mockEditor()
    const { user } = await openEditor()
    await user.click(within(await rowMenu(user, 'e_button')).getByRole('menuitem', { name: 'Copy style' }))
    const onHeading = within(await rowMenu(user, 'e_heading')).getByRole('menuitem', { name: /^Paste style/ })
    expect(onHeading).toHaveAttribute('aria-disabled', 'true')
    expect(onHeading).toHaveTextContent('The copied style is from a button, so it can’t go on a heading.')
    await user.keyboard('{Escape}')

    await user.click(within(await rowMenu(user, 'e_heading')).getByRole('menuitem', { name: 'Copy style' }))
    const onText = within(await rowMenu(user, 'e_text')).getByRole('menuitem', { name: /^Paste style/ })
    expect(onText).not.toHaveAttribute('aria-disabled')
    expect(onText).toHaveTextContent(/^Paste style$/)
  })

  it('several selected: Paste style to all says when the style fits none of them', async () => {
    mockEditor()
    const { user, fromCanvas } = await openEditor()
    await user.click(within(await rowMenu(user, 'e_button')).getByRole('menuitem', { name: 'Copy style' }))
    fromCanvas({ type: 'click', id: 'e_heading', ctrl: false, shift: false, meta: false })
    fromCanvas({ type: 'click', id: 'e_text', ctrl: true, shift: false, meta: false })
    expect(await screen.findByTestId('group-toolbar')).toBeInTheDocument()
    fromCanvas({ type: 'context-menu', id: 'e_text', x: 40, y: 380 })
    const menu = await screen.findByRole('menu', { name: '2 selected items: actions' })
    const paste = within(menu).getByRole('menuitem', { name: /^Paste style to all/ })
    expect(paste).toHaveAttribute('aria-disabled', 'true')
    expect(paste).toHaveTextContent('The copied style is from a button, so it doesn’t fit any of the selected items.')
  })

  it('reads in Bangla', async () => {
    await setAdminLocale('bn')
    mockEditor()
    const { user } = await openEditor()
    const menu = await rowMenu(user, 'e_text')
    const paste = within(menu).getAllByRole('menuitem').find((item) => item.getAttribute('aria-disabled') === 'true' && /স্টাইল/.test(item.textContent ?? ''))
    expect(paste).toBeDefined()
    expect(paste?.textContent).not.toMatch(/[A-Za-z]{3,}/)
  })
})

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { envelope, isEditorShortcut, type CanvasMessage } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import type { BuilderContent } from '@/storefront/builder/types'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { setLocked, setName } from './item-marks'
import { detail, seedFullMode } from './test-helpers'
import { findNode } from './tree'

/* U3 in the whole editor: Rename, Lock and Ungroup from Layers, the page, the keyboard and the side panel. */

const toasts = vi.hoisted(() => ({ info: vi.fn() }))
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, ...toasts }) }
})

type Backend = { puts: { revision: number; content: BuilderContent }[] }

function mockEditor(content: BuilderContent = cloneSample()): Backend {
  const b: Backend = { puts: [] }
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
    'PUT /storefront/builder/documents/doc-1/draft': (init) => {
      const body = JSON.parse(String(init.body)) as Backend['puts'][number]
      b.puts.push(body)
      return ok(detail(body.content, body.revision + 1))
    },
  })
  return b
}

async function openEditor() {
  const user = userEvent.setup()
  renderRoutes(routes, '/storefront/builder/doc-1')
  const frame = (await screen.findByTitle(/Page canvas/)) as HTMLIFrameElement
  const posted = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
  const fromCanvas = (data: CanvasMessage) =>
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: frame.contentWindow })))
  fromCanvas({ type: 'ready' })
  await user.click(screen.getByRole('button', { name: 'Layers' }))
  await screen.findByRole('tree')
  return { user, fromCanvas, posted }
}

const key = (name: string): CanvasMessage => ({ type: 'key', key: name, ctrl: false, shift: false, meta: false })
const click = (id: string, ctrl = false): CanvasMessage => ({ type: 'click', id, ctrl, shift: false, meta: false })
const row = (id: string) => screen.getByTestId(`layer-${id}`)
const rowIds = () => within(screen.getByRole('tree')).getAllByRole('treeitem').map((r) => r.dataset.testid!.replace('layer-', ''))
const saved = (b: Backend, id: string) => findNode(b.puts.at(-1)!.content, id)?.node as { name?: string; locked?: boolean } | undefined

beforeEach(() => {
  seedFullMode()
  toasts.info.mockReset()
})

describe('store builder editor (U3 names)', () => {
  it('F2 on the page names the selected item; Layers, the side panel and the draft show it', async () => {
    const b = mockEditor()
    const { user, fromCanvas } = await openEditor()
    expect(isEditorShortcut({ key: 'F2', ctrlKey: false, metaKey: false })).toBe(true)
    fromCanvas(click('e_heading'))
    fromCanvas(key('F2'))
    const dialog = await screen.findByRole('dialog', { name: 'Name this item' })
    await user.type(within(dialog).getByLabelText('Name'), 'Main title{Enter}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Name this item' })).toBeNull())
    expect(row('e_heading')).toHaveTextContent('Main titleHeading')
    expect(screen.getByRole('heading', { name: 'Main title · Heading' })).toBeInTheDocument()
    await waitFor(() => expect(saved(b, 'e_heading')?.name).toBe('Main title'), { timeout: 4000 })

    // Undo takes the name away again.
    fromCanvas({ type: 'key', key: 'z', ctrl: true, shift: false, meta: false })
    await waitFor(() => expect(row('e_heading')).not.toHaveTextContent('Main title'))
  })

  it('is in the Layers menu and on F2 and double click there, for columns too; search finds both names', async () => {
    mockEditor(setName(cloneSample(), 'e_text', 'Our promise'))
    const { user } = await openEditor()
    fireEvent.doubleClick(within(row('c_story_text')).getByText(/Column 1/))
    let dialog = await screen.findByRole('dialog', { name: 'Name this item' })
    await user.type(within(dialog).getByLabelText('Name'), 'Words')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(row('c_story_text')).toHaveTextContent(/WordsColumn 1/))

    await user.click(within(row('e_button')).getByRole('button', { name: /More actions/ }))
    await user.click(await screen.findByRole('menuitem', { name: /^Rename/ }))
    dialog = await screen.findByRole('dialog', { name: 'Name this item' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await user.type(screen.getByRole('searchbox'), 'promise')
    await waitFor(() => expect(screen.getAllByText('Our promise').length).toBeGreaterThan(0))
    expect(rowIds()).toContain('e_text')
  })
})

describe('store builder editor (U3 locks)', () => {
  it('locks from the page menu: no handles, no edits, fields off; Unlock in the message frees it', async () => {
    const b = mockEditor()
    const { user, fromCanvas, posted } = await openEditor()
    await user.click(within(row('s_story')).getByRole('button', { name: /More actions/ }))
    await user.click(await screen.findByRole('menuitem', { name: 'Lock' }))
    await waitFor(() => expect(saved(b, 's_story')?.locked).toBe(true), { timeout: 4000 })
    expect(screen.getByTestId('layer-lock-s_story')).toBeInTheDocument()
    // Nothing in it has a handle; the next section still has.
    expect(within(row('e_heading')).queryByRole('button', { name: /^Drag/ })).toBeNull()
    expect(within(row('s_features')).getByRole('button', { name: /^Drag/ })).toBeInTheDocument()

    fromCanvas(click('e_heading'))
    const note = await screen.findByTestId('inspector-locked')
    expect(note).toHaveTextContent('which is locked')
    expect(screen.getByTestId('inspector-read-only')).toBeDisabled()

    const before = rowIds()
    for (const name of ['Delete', 'F2', 'Enter']) fromCanvas(key(name))
    fromCanvas({ ...key('ArrowDown'), alt: true } as CanvasMessage)
    fromCanvas({ type: 'key', key: 'd', ctrl: true, shift: false, meta: false })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(rowIds()).toEqual(before)
    posted.mockClear()
    fromCanvas({ type: 'text-edit-start', id: 'e_heading', field: 'text', kind: 'text' } as unknown as CanvasMessage)
    expect(posted.mock.calls.some(([message]) => JSON.stringify(message).includes('end-text-edit'))).toBe(true)

    const [message, options] = toasts.info.mock.calls.at(-1)! as [string, { action: { label: string; onClick: () => void } }]
    expect(message).toMatch(/^“.+” is locked\. Unlock it to change it\.$/)
    expect(toasts.info.mock.calls.length).toBeGreaterThanOrEqual(6)
    act(() => options.action.onClick())
    await waitFor(() => expect(screen.queryByTestId('inspector-locked')).toBeNull())
    await waitFor(() => expect(within(row('e_heading')).getByRole('button', { name: /^Drag/ })).toBeInTheDocument())
  })

  it('locks and unlocks several at once, and says so in the side panel', async () => {
    mockEditor(setLocked(cloneSample(), ['e_text'], true))
    const { user, fromCanvas } = await openEditor()
    fromCanvas(click('e_heading'))
    fromCanvas(click('e_text', true))
    expect(await screen.findByTestId('inspector-locked')).toHaveTextContent('One or more of these are locked.')
    await user.click(within(screen.getByTestId('inspector-locked')).getByRole('button', { name: 'Unlock' }))
    await waitFor(() => expect(screen.queryByTestId('inspector-locked')).toBeNull())
    expect(screen.queryByTestId('layer-lock-e_text')).toBeNull()
  })
})

describe('store builder editor (U3 laptop and reset)', () => {
  it('draws the computer at laptop width, writes laptop values and keeps the computer’s order', async () => {
    const b = mockEditor()
    const { user, fromCanvas, posted } = await openEditor()
    fromCanvas(click('e_heading'))
    await user.click(within(screen.getByRole('group', { name: 'Canvas width' })).getByRole('button', { name: 'Laptop view' }))
    expect(screen.getByTestId('preview-size-button')).toHaveTextContent('1152 px')
    await waitFor(() => expect((screen.getByTitle(/Page canvas/) as HTMLIFrameElement).style.width).toBe('1152px'))
    // For the page itself a laptop is a computer.
    const rendered = posted.mock.calls.map(([message]) => (message as unknown as { data?: { type?: string; device?: string } })).map((m) => JSON.stringify(m)).filter((m) => m.includes('"render"')).at(-1)!
    expect(rendered).toContain('"device":"desktop"')

    await user.click(screen.getByRole('tab', { name: 'Style' }))
    expect(screen.getByTestId('style-device-banner')).toHaveTextContent('Styling for Laptop')
    const size = within(screen.getByTestId('style-group-typography')).getByLabelText('Text size')
    await user.clear(size)
    await user.type(size, '30{Enter}')
    await waitFor(() => expect(b.puts.length).toBeGreaterThan(0), { timeout: 4000 })
    const style = (findNode(b.puts.at(-1)!.content, 'e_heading')!.node as { style: Record<string, { typography?: { size?: string } }> }).style
    expect(style.laptop).toEqual({ typography: { size: '30px' } })

    await user.click(within(screen.getByRole('group', { name: 'Canvas width' })).getByRole('button', { name: 'Desktop view' }))
    expect(screen.getByTestId('style-device-banner')).toHaveTextContent('Styling for Desktop')
    expect(screen.queryByTestId('preview-size-button')).toBeNull()
  })

  it('resets the style of an item from its menu, and of several at once', async () => {
    const b = mockEditor()
    const { user, fromCanvas } = await openEditor()
    const styleOf = (id: string) => (findNode(b.puts.at(-1)!.content, id)!.node as { style: object }).style
    await user.click(within(row('e_heading')).getByRole('button', { name: /More actions/ }))
    await user.click(await screen.findByRole('menuitem', { name: 'Reset style' }))
    await waitFor(() => expect(b.puts.length).toBe(1), { timeout: 4000 })
    expect(styleOf('e_heading')).toEqual({})
    // Nothing left to reset: the menu does not offer it.
    await user.click(within(row('e_heading')).getByRole('button', { name: /More actions/ }))
    await screen.findByRole('menuitem', { name: 'Copy style' })
    expect(screen.queryByRole('menuitem', { name: 'Reset style' })).toBeNull()
    await user.keyboard('{Escape}')
    fromCanvas({ type: 'key', key: 'z', ctrl: true, shift: false, meta: false })
    await waitFor(() => expect(styleOf('e_heading')).not.toEqual({}), { timeout: 4000 })
  })
})

describe('store builder editor (U3 ungroup)', () => {
  it('takes an inner row apart from its menu; undo puts it back', async () => {
    mockEditor()
    const { user, fromCanvas } = await openEditor()
    await user.click(within(row('e_row')).getByRole('button', { name: /More actions/ }))
    await user.click(await screen.findByRole('menuitem', { name: 'Ungroup' }))
    await waitFor(() => expect(rowIds()).not.toContain('e_row'))
    expect(rowIds()).toEqual(expect.arrayContaining(['e_feat_a', 'e_spacer', 'e_divider']))
    fromCanvas({ type: 'key', key: 'z', ctrl: true, shift: false, meta: false })
    await waitFor(() => expect(rowIds()).toContain('e_row'))
  })
})

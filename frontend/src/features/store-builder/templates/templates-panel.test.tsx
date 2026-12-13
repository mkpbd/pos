import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { envelope, type ParentMessage } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import type { Section } from '@/storefront/builder/types'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { detail } from '../test-helpers'
import type { BuilderTemplate } from './api'

const toastSuccess = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: toastSuccess }) }
})

// B23c: the browser download of a templates file.
const downloadFile = vi.hoisted(() => vi.fn(async () => ({ filename: 'my-templates.json', size: 10, contentType: 'application/json' })))
vi.mock('@/lib/api/download', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/api/download')>()), downloadFile }))

beforeEach(() => {
  toastSuccess.mockReset()
  downloadFile.mockClear()
})

const template = (over: Partial<BuilderTemplate>): BuilderTemplate => ({
  id: 't', scope: 'section', preset: null, category: 'hero', name: 'Template', description: null, thumbnail_url: null, allowed_in: ['page', 'cms', 'zone'], source: 'builtin', ...over,
})

const LIBRARY: BuilderTemplate[] = [
  template({ id: 'vegan-hero', preset: 'vegan', category: 'hero', name: 'Fresh hero', description: 'A big banner with a call to action', thumbnail_url: '/builder-templates/vegan-hero.webp' }),
  template({ id: 'classic-grid', preset: 'classic', category: 'products', name: 'Best sellers row' }),
  template({ id: 'cta-band', category: 'cta', name: 'Call-to-action band' }),
  template({ id: 'header-bar', category: 'header', name: 'Logo and menu', allowed_in: ['header'] }),
  template({ id: 'about-page', scope: 'page', category: 'pages', name: 'About us', allowed_in: ['page', 'cms'] }),
  template({ id: 'site-vegan', scope: 'site', preset: 'vegan', category: null, name: 'Vegan Market', allowed_in: ['page'] }),
  template({ id: 'mine-1', source: 'mine', category: 'promo', name: 'Eid offer banner', allowed_in: ['page'] }),
]

const visible = { desktop: true, tablet: true, mobile: true }
const common = { style: {}, visibility: visible, hidden: false, schedule: null, translations: {} }
/** What instantiate returns: fresh ids (one colliding with the sample on purpose). */
const instantiated = (): Section[] => [
  {
    id: 's_hero', type: 'section', props: { layout: 'boxed', anchor: null }, ...common,
    columns: [{ id: 'c_t1', type: 'column', width: { base: 100 }, style: {}, elements: [{ id: 'e_t1', type: 'heading', props: { text: 'Fresh from the farm', level: 2, link: null }, ...common } as never] }],
  },
  {
    id: 's_t2', type: 'section', props: { layout: 'boxed', anchor: null }, ...common,
    columns: [{ id: 'c_t2', type: 'column', width: { base: 100 }, style: {}, elements: [{ id: 'e_t2', type: 'heading', props: { text: 'Order by noon', level: 2, link: null }, ...common } as never] }],
  },
]

const themeDraft = (preset: string) => ({
  settings: { ...bootstrapFixture().theme, logo_media_id: null, favicon_media_id: null, palette: [], preset },
  draft_revision: 1, has_unpublished_changes: false, published: null, preview_url: null, custom_css: null, has_custom_css: false,
})

type Calls = { instantiate: { id: string; body: unknown }[]; saved: unknown[]; deleted: string[]; puts: unknown[] }

function mockEditor(options: { kind?: 'page' | 'header'; preset?: string; templates?: () => ReturnType<typeof ok>; extra?: Parameters<typeof mockApi>[0]; headerSections?: Section[] } = {}) {
  const calls: Calls = { instantiate: [], saved: [], deleted: [], puts: [] }
  const doc = options.kind === 'header' ? { ...detail({ schema_version: 1, sections: options.headerSections ?? [] } as never, 1), kind: 'header' as const, key: 'header', title: 'Header', path: null, preview_url: null } : detail(cloneSample(), 3)
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish'] })),
    'GET /storefront/builder/documents/doc-1': ok(doc),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({ bootstrap: bootstrapFixture(), store_url: 'https://shop.test', locales: ['en'] }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
    'GET /storefront/theme/draft': ok(themeDraft(options.preset ?? 'vegan')),
    'GET /storefront/builder/templates': options.templates ?? (() => ok(LIBRARY)),
    'POST /storefront/builder/templates/vegan-hero/instantiate': (init) => {
      calls.instantiate.push({ id: 'vegan-hero', body: JSON.parse(String(init.body)) })
      return ok({ template: { id: 'vegan-hero', name: 'Fresh hero', scope: 'section', source: 'builtin' }, context: 'page', nodes: instantiated(), imported: { media: 2, banners: 0, banners_reused: 0 } })
    },
    'POST /storefront/builder/templates/header-bar/instantiate': (init) => {
      calls.instantiate.push({ id: 'header-bar', body: JSON.parse(String(init.body)) })
      return ok({ template: { id: 'header-bar', name: 'Logo and menu', scope: 'section', source: 'builtin' }, context: 'header', nodes: instantiated(), imported: { media: 0, banners: 0, banners_reused: 0 } })
    },
    'POST /storefront/builder/templates': (init) => {
      const body = JSON.parse(String(init.body)) as { name: string }
      calls.saved.push(body)
      return body.name === 'Too many' ? fail(422, 'TEMPLATE_LIMIT_REACHED', 'Limit reached.') : { status: 201, ...ok(template({ id: 'mine-2', source: 'mine', name: body.name })) }
    },
    'DELETE /storefront/builder/templates/mine-1': () => {
      calls.deleted.push('mine-1')
      return { status: 204 }
    },
    'PUT /storefront/builder/documents/doc-1/draft': (init) => {
      const body = JSON.parse(String(init.body)) as { revision: number; content: unknown }
      calls.puts.push(body)
      return ok(detail(cloneSample(), body.revision + 1))
    },
    ...options.extra,
  })
  return calls
}

async function openTemplates(user: ReturnType<typeof userEvent.setup>) {
  renderRoutes(routes, '/storefront/builder/doc-1')
  await screen.findByTestId('store-builder-editor')
  await user.click(screen.getByRole('button', { name: 'Templates' }))
  return screen.findByTestId('templates-panel')
}

const cardNames = (panel: HTMLElement) => within(panel).queryAllByRole('button', { name: /^Insert / }).map((b) => b.getAttribute('aria-label')!.slice('Insert '.length))

describe('store builder: Templates tab (B5)', () => {
  it('shows only the section and page templates allowed on this document, with a thumbnail or a placeholder', async () => {
    const user = userEvent.setup()
    mockEditor()
    const panel = await openTemplates(user)
    await waitFor(() => expect(cardNames(panel)).toEqual(['Fresh hero', 'Best sellers row', 'Call-to-action band', 'Eid offer banner', 'About us']))
    // A header template and the site templates are not offered on a page.
    expect(within(panel).queryByText('Logo and menu')).toBeNull()
    expect(within(panel).queryByText('Vegan Market')).toBeNull()
    expect(within(panel).getByRole('region', { name: 'Page templates' })).toHaveTextContent('About us')
    expect(screen.getByTestId('template-vegan-hero').querySelector('img')).toHaveAttribute('src', '/builder-templates/vegan-hero.webp')
    expect(within(screen.getByTestId('template-cta-band')).getByTestId('template-placeholder')).toHaveTextContent('Call-to-action band')
  })

  it('filters by this theme’s look, Mine, category and search', async () => {
    const user = userEvent.setup()
    mockEditor({ preset: 'vegan' })
    const panel = await openTemplates(user)
    await waitFor(() => expect(cardNames(panel)).toHaveLength(5))
    // B23b: the shared segmented control (radios) and the Select primitive.
    const filters = within(panel).getByRole('radiogroup', { name: 'Show templates' })

    await user.click(within(filters).getByRole('radio', { name: 'Vegan look' }))
    expect(cardNames(panel)).toEqual(['Fresh hero'])
    await user.click(within(filters).getByRole('radio', { name: 'Mine' }))
    expect(cardNames(panel)).toEqual(['Eid offer banner'])
    // B23c: own templates have the library's ⋯ menu.
    expect(within(panel).getByRole('button', { name: 'More actions for template Eid offer banner' })).toBeInTheDocument()

    await user.click(within(filters).getByRole('radio', { name: 'All' }))
    await user.click(within(panel).getByRole('combobox', { name: 'Category' }))
    await user.click(screen.getByRole('option', { name: 'Products' }))
    expect(cardNames(panel)).toEqual(['Best sellers row'])
    await user.click(within(panel).getByRole('combobox', { name: 'Category' }))
    await user.click(screen.getByRole('option', { name: 'All categories' }))
    await user.type(within(panel).getByRole('searchbox', { name: 'Search templates' }), 'call to')
    expect(cardNames(panel)).toEqual(['Fresh hero'])
    await user.clear(within(panel).getByRole('searchbox', { name: 'Search templates' }))
    await user.type(within(panel).getByRole('searchbox', { name: 'Search templates' }), 'zzz')
    expect(within(panel).getByText('No template matches “zzz”.')).toBeInTheDocument()
  })

  it('has no look filter when the theme’s preset has no templates; a header gets header templates', async () => {
    const user = userEvent.setup()
    mockEditor({ preset: 'default', kind: 'header' })
    const panel = await openTemplates(user)
    await waitFor(() => expect(cardNames(panel)).toEqual(['Logo and menu']))
    expect(within(panel).queryByRole('button', { name: /look$/ })).toBeNull()
  })

  it('a header template replaces the whole header with "Use this header" (one undo step brings the old one back)', async () => {
    const user = userEvent.setup()
    const old = { ...instantiated()[1]!, id: 's_old', columns: [{ id: 'c_old', type: 'column', width: { base: 100 }, style: {}, elements: [{ id: 'e_old', type: 'heading', props: { text: 'Old header', level: 2, link: null }, ...common } as never] }] } as Section
    const calls = mockEditor({ preset: 'default', kind: 'header', headerSections: [old] })
    const panel = await openTemplates(user)
    // "Use this header" first; Insert (adds below) stays as an icon.
    await user.click(await within(panel).findByRole('button', { name: 'Use this header' }))
    expect(within(panel).getByRole('button', { name: 'Insert Logo and menu' })).toHaveAttribute('title', 'Add its sections to the current one instead')
    await waitFor(() => expect(calls.instantiate).toEqual([{ id: 'header-bar', body: { context: 'header' } }]))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Logo and menu is in place. Undo (Ctrl+Z) brings the old one back.'))

    await user.click(screen.getByRole('button', { name: 'Layers' }))
    const sections = () => within(screen.getByRole('tree')).getAllByRole('treeitem').filter((row) => row.getAttribute('aria-level') === '1').map((row) => row.getAttribute('aria-label'))
    await waitFor(() => expect(sections()).toEqual(['Section · Heading: Fresh from the farm', 'Section · Heading: Order by noon']))
    await user.click(within(screen.getByRole('banner', { name: 'Editor toolbar' })).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(sections()).toEqual(['Section · Heading: Old header']))
  })

  it('inserts a template after the selected section in one undo step and selects it', async () => {
    const user = userEvent.setup()
    const calls = mockEditor()
    renderRoutes(routes, '/storefront/builder/doc-1')
    await screen.findByTestId('store-builder-editor')
    await user.click(screen.getByRole('button', { name: 'Layers' }))
    const before = within(screen.getByRole('tree')).getAllByRole('treeitem').filter((row) => row.getAttribute('aria-level') === '1').map((row) => row.getAttribute('aria-label'))
    await user.click(within(screen.getByRole('tree')).getByRole('button', { name: /^Heading.*Made fresh/ }))

    await user.click(screen.getByRole('button', { name: 'Templates' }))
    await user.click(await screen.findByRole('button', { name: 'Insert Fresh hero' }))
    await waitFor(() => expect(calls.instantiate).toEqual([{ id: 'vegan-hero', body: { context: 'page' } }]))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('“Fresh hero” added. 2 images were added to your media library.'))

    await user.click(screen.getByRole('button', { name: 'Layers' }))
    const sections = () => within(screen.getByRole('tree')).getAllByRole('treeitem').filter((row) => row.getAttribute('aria-level') === '1')
    const labels = sections().map((row) => row.getAttribute('aria-label'))
    expect(labels).toHaveLength(before.length + 2)
    const at = labels.indexOf('Section · Heading: Fresh from the farm')
    expect(at).toBeGreaterThan(0)
    expect(labels[at + 1]).toBe('Section · Heading: Order by noon')
    expect(sections()[at]).toHaveAttribute('aria-selected', 'true')

    // One undo removes both sections.
    await user.click(within(screen.getByRole('banner', { name: 'Editor toolbar' })).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(sections().map((row) => row.getAttribute('aria-label'))).toEqual(before))
  })

  it('B24c: Preview draws a template on the canvas; Cancel leaves the page and undo untouched; Insert adds what was shown as one undo step', async () => {
    const user = userEvent.setup()
    const calls = mockEditor()
    renderRoutes(routes, '/storefront/builder/doc-1')
    await screen.findByTestId('store-builder-editor')
    const child = (screen.getByTitle(/Page canvas/) as HTMLIFrameElement).contentWindow!
    const posted: ParentMessage[] = []
    vi.spyOn(child, 'postMessage').mockImplementation((data: unknown) => void posted.push(data as ParentMessage))
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope({ type: 'ready' }), origin: window.location.origin, source: child })))
    const drawn = () => JSON.stringify(posted.filter((m) => m.type === 'render').at(-1) ?? null)
    const undo = within(screen.getByRole('banner', { name: 'Editor toolbar' })).getByRole('button', { name: 'Undo' })
    const topSections = () => within(screen.getByRole('tree')).getAllByRole('treeitem').filter((row) => row.getAttribute('aria-level') === '1').map((row) => row.getAttribute('aria-label'))
    await user.click(screen.getByRole('button', { name: 'Layers' }))
    const before = topSections()

    await user.click(screen.getByRole('button', { name: 'Templates' }))
    await user.click(await screen.findByRole('button', { name: 'Preview Fresh hero on the page' }))
    let bar = await screen.findByRole('region', { name: 'Template preview' })
    expect(bar).toHaveTextContent('Preview of “Fresh hero” — not on your page yet.')
    await waitFor(() => expect(drawn()).toContain('Order by noon'))
    expect(undo).toBeDisabled()

    await user.click(within(bar).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('region', { name: 'Template preview' })).not.toBeInTheDocument()
    await waitFor(() => expect(drawn()).not.toContain('Order by noon'))
    expect(undo).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Layers' }))
    expect(topSections()).toEqual(before)
    // The preview's instantiate (its imported photos / banners stay in the library, reused next time).
    expect(calls.instantiate).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Templates' }))
    await user.click(await screen.findByRole('button', { name: 'Preview Fresh hero on the page' }))
    bar = await screen.findByRole('region', { name: 'Template preview' })
    await user.click(within(bar).getByRole('button', { name: 'Insert it' }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('“Fresh hero” added. 2 images were added to your media library.'))
    // Insert adds what was previewed: no second instantiate.
    expect(calls.instantiate).toHaveLength(2)
    expect(screen.queryByRole('region', { name: 'Template preview' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Layers' }))
    expect(topSections()).toHaveLength(before.length + 2)
    await user.click(undo)
    await waitFor(() => expect(topSections()).toEqual(before))
  })

  it('shows an error with a retry when templates can’t be loaded', async () => {
    const user = userEvent.setup()
    let failing = true
    mockEditor({ templates: () => (failing ? fail(500, 'SERVER_ERROR', 'Server unavailable.') : ok(LIBRARY)) })
    const panel = await openTemplates(user)
    expect(await within(panel).findByText('Templates couldn’t be loaded')).toBeInTheDocument()
    failing = false
    await user.click(within(panel).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(cardNames(panel)).toHaveLength(5))
  })

  it('saves a section as a template from Layers and deletes an own template after confirming', async () => {
    const user = userEvent.setup()
    const calls = mockEditor()
    renderRoutes(routes, '/storefront/builder/doc-1')
    await screen.findByTestId('store-builder-editor')
    await user.click(screen.getByRole('button', { name: 'Layers' }))
    const tree = screen.getByRole('tree')
    const first = within(tree).getAllByRole('treeitem').find((row) => row.getAttribute('aria-level') === '1')!
    await user.click(within(first).getByRole('button', { name: /^More actions for/ }))
    await user.click(await screen.findByRole('menuitem', { name: 'Save as template' }))

    const dialog = await screen.findByRole('dialog', { name: 'Save as template' })
    await user.click(within(dialog).getByRole('button', { name: 'Save template' }))
    expect(within(dialog).getByText('Enter a name.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Name'), 'Too many')
    await user.click(within(dialog).getByRole('button', { name: 'Save template' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('You have 100 saved templates')

    await user.clear(within(dialog).getByLabelText('Name'))
    await user.type(within(dialog).getByLabelText('Name'), 'Our hero')
    await user.type(within(dialog).getByLabelText('Description (optional)'), 'For the front page')
    await user.click(within(dialog).getByRole('button', { name: 'Save template' }))
    await waitFor(() => expect(calls.saved).toHaveLength(2))
    const sample = cloneSample()
    expect(calls.saved[1]).toEqual({ name: 'Our hero', description: 'For the front page', scope: 'section', context: 'page', section: sample.sections[0] })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Save as template' })).toBeNull())

    await user.click(screen.getByRole('button', { name: 'Templates' }))
    await user.click(await screen.findByRole('button', { name: 'More actions for template Eid offer banner' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Delete…' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete the template “Eid offer banner”?' })
    await user.click(within(confirm).getByRole('button', { name: 'Delete template' }))
    await waitFor(() => expect(calls.deleted).toEqual(['mine-1']))
  })

  it('Mine is a library: edit details, replace with the selected section, duplicate, download, import and save the whole page (B23c)', async () => {
    const user = userEvent.setup()
    const lib = { patched: [] as unknown[], replaced: [] as unknown[], duplicated: [] as string[], imported: 0 }
    const calls = mockEditor({
      extra: {
        'PATCH /storefront/builder/templates/mine-1': (init) => {
          const body = JSON.parse(String(init.body)) as { name: string }
          lib.patched.push(body)
          return ok(template({ id: 'mine-1', source: 'mine', category: 'promo', name: body.name, allowed_in: ['page'] }))
        },
        'PUT /storefront/builder/templates/mine-1/content': (init) => {
          lib.replaced.push(JSON.parse(String(init.body)))
          return ok(template({ id: 'mine-1', source: 'mine', name: 'Eid offer banner', allowed_in: ['page'] }))
        },
        'POST /storefront/builder/templates/mine-1/duplicate': () => {
          lib.duplicated.push('mine-1')
          return { status: 201, ...ok(template({ id: 'mine-3', source: 'mine', name: 'Eid offer banner (copy)', allowed_in: ['page'] })) }
        },
        'POST /storefront/builder/templates/import': (init) => {
          expect(init.body).toBeInstanceOf(FormData)
          lib.imported++
          return { status: 201, ...ok({ templates: [template({ id: 'mine-4', source: 'mine', name: 'Imported' })], mapped: {}, missing: [{ type: 'product', name: 'Mug' }], dropped_elements: [], skipped: [] }) }
        },
      },
    })
    renderRoutes(routes, '/storefront/builder/doc-1')
    await screen.findByTestId('store-builder-editor')
    // Select an element: "replace" takes the section it is in.
    await user.click(screen.getByRole('button', { name: 'Layers' }))
    await user.click(within(screen.getByRole('tree')).getByRole('button', { name: /^Heading.*Made fresh/ }))
    await user.click(screen.getByRole('button', { name: 'Templates' }))
    const panel = await screen.findByTestId('templates-panel')
    await waitFor(() => expect(cardNames(panel)).toHaveLength(5))
    await user.click(within(within(panel).getByRole('radiogroup', { name: 'Show templates' })).getByRole('radio', { name: 'Mine' }))
    expect(cardNames(panel)).toEqual(['Eid offer banner'])
    const more = () => within(panel).getByRole('button', { name: 'More actions for template Eid offer banner' })

    // Edit details: name, description, category.
    await user.click(more())
    await user.click(await screen.findByRole('menuitem', { name: 'Edit details…' }))
    const edit = await screen.findByRole('dialog', { name: 'Edit template' })
    await user.clear(within(edit).getByLabelText('Name'))
    expect(within(edit).getByText('Enter a name.')).toBeInTheDocument()
    expect(within(edit).getByRole('button', { name: 'Save changes' })).toBeDisabled()
    await user.type(within(edit).getByLabelText('Name'), 'Eid banner')
    await user.type(within(edit).getByLabelText('Description (optional)'), 'For Eid')
    await user.click(within(edit).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(lib.patched).toEqual([{ name: 'Eid banner', description: 'For Eid', category: 'promo' }]))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit template' })).toBeNull())

    // Replace with the selected section, after confirming.
    await user.click(more())
    await user.click(await screen.findByRole('menuitem', { name: 'Replace with selected section' }))
    await user.click(within(await screen.findByRole('alertdialog', { name: 'Replace “Eid offer banner”?' })).getByRole('button', { name: 'Replace' }))
    await waitFor(() => expect(lib.replaced).toHaveLength(1))
    const replaced = lib.replaced[0] as { context: string; section: Section }
    expect(replaced.context).toBe('page')
    expect(cloneSample().sections).toContainEqual(replaced.section)
    expect(JSON.stringify(replaced.section)).toContain('Made fresh')

    // Duplicate and download.
    await user.click(more())
    await user.click(await screen.findByRole('menuitem', { name: 'Duplicate' }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Copied as “Eid offer banner (copy)”.'))
    expect(lib.duplicated).toEqual(['mine-1'])
    await user.click(more())
    await user.click(await screen.findByRole('menuitem', { name: 'Download (.json)' }))
    await waitFor(() => expect(downloadFile).toHaveBeenCalledWith('/storefront/builder/templates/export', expect.objectContaining({ method: 'POST', body: { ids: ['mine-1'] } })))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Downloaded my-templates.json.'))
    await user.click(within(panel).getByRole('button', { name: 'Download all' }))
    await waitFor(() => expect(downloadFile).toHaveBeenCalledTimes(2))

    // Import a file from another store.
    await user.upload(within(panel).getByLabelText('Import templates from a file'), new File(['{}'], 'templates.json', { type: 'application/json' }))
    await waitFor(() => expect(lib.imported).toBe(1))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('1 template imported. Pictures, products or elements this store can’t use were left out.'))

    // The whole page as a page template.
    await user.click(within(panel).getByRole('button', { name: 'Save this page' }))
    const save = await screen.findByRole('dialog', { name: 'Save page as template' })
    await user.type(within(save).getByLabelText('Name'), 'Whole home')
    await user.click(within(save).getByRole('button', { name: 'Save template' }))
    await waitFor(() => expect(calls.saved).toEqual([{ name: 'Whole home', description: null, context: 'page', scope: 'page', sections: cloneSample().sections }]))
  })

  it('explains how to fill Mine when there is nothing saved yet (B23c)', async () => {
    const user = userEvent.setup()
    mockEditor({ templates: () => ok(LIBRARY.filter((t) => t.source !== 'mine')) })
    const panel = await openTemplates(user)
    await waitFor(() => expect(cardNames(panel)).toHaveLength(4))
    await user.click(within(within(panel).getByRole('radiogroup', { name: 'Show templates' })).getByRole('radio', { name: 'Mine' }))
    expect(within(panel).getByText('No saved templates yet')).toBeInTheDocument()
    expect(within(panel).getByText(/Select a section, then choose “Save as template”/)).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Download all' })).toBeNull()
    expect(within(panel).getByRole('button', { name: 'Import' })).toBeInTheDocument()
  })
})

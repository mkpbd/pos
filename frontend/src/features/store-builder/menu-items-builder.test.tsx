import { useState } from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { MenuItemNode } from '@/features/storefront/api'
import { freeMenuLocations } from '@/features/storefront/menu-tree'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import type { Column, Element, Section } from '@/storefront/builder/types'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes, renderWithQuery } from '@/test/utils'
import { buildElement } from './inspector/create-element'
import { Inspector, type BuilderContent, type BuilderNode, type ElementsMetadata, type InspectorCommand } from './inspector'
import { preloadInspectorForms } from './inspector/lazy-forms'
import { elementsShowingMenu } from './render-tree'
import { detail } from './test-helpers'

/*
 * MB: the Menu element edits its menu's items inside the page builder ("Edit menu items": the
 * Menus editor with the "Add to menu" palette), makes a new menu for itself, and the canvas draws
 * the saved items at once.
 */

vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: vi.fn(), success: vi.fn() }) }
})

beforeAll(() => preloadInspectorForms())
afterEach(() => resetAdminLocale())

const registry: ElementsMetadata = { types: [...ELEMENT_REGISTRY], limits: {}, enums: {} }
const common = { style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} }
const MAIN = '01a1c9d9-0000-7000-8000-0000000000e1'
const NEW = '01a1c9d9-0000-7000-8000-0000000000e2'

function menuElement(menuId: string | null): Element {
  const base = buildElement('menu', registry, new Set())!
  return { ...base, id: 'e_menu01', props: { ...base.props, menu_id: menuId } } as unknown as Element
}
function sectionWith(element: Element): Section {
  const column: Column = { id: 'c_menu01', type: 'column', width: { base: 100 }, style: {}, elements: [element] }
  return { id: 's_menu01', type: 'section', props: { layout: 'boxed', anchor: null }, ...common, columns: [column] } as Section
}

const summary = (id: string, name: string, location: string) => ({ id, name, location, location_label: name, is_active: true, updated_at: null })
const item = (label: string): MenuItemNode => ({ id: `i-${label}`, type: 'custom', label, url: `/${label.toLowerCase()}`, target_id: null, open_in_new_tab: false, is_visible: true, is_mega: false, mega_columns: null, image_media_id: null, children: [] })
const targets = { pages: [{ id: 'p-1', slug: 'about-us', title: 'About us', status: 'published' }], categories: [], brands: [], blog_categories: [], blog_posts: [] }

/** The menus API: Main (main navigation, one item); a new menu takes the place it is given. */
function menusApi() {
  const puts: { id: string; items: MenuItemNode[] }[] = []
  const posts: Record<string, unknown>[] = []
  const menus = [{ ...summary(MAIN, 'Main', 'main'), items: [item('Shoes')] }]
  const routesMap: Parameters<typeof mockApi>[0] = {
    'GET /storefront/menus': () => ok(menus.map(({ items: _items, ...m }) => m)),
    [`GET /storefront/menus/${MAIN}`]: () => ok(menus[0]),
    [`GET /storefront/menus/${NEW}`]: () => ok(menus[1]),
    'POST /storefront/menus': (init) => {
      const body = JSON.parse(String(init.body)) as { name: string; location: string }
      posts.push(body)
      menus.push({ ...summary(NEW, body.name, body.location), items: [] })
      return ok(menus[1])
    },
    'GET /storefront/link-targets': ok(targets),
    'GET /storefront/builder/documents': ok([]),
  }
  for (const id of [MAIN, NEW]) {
    routesMap[`PUT /storefront/menus/${id}/items`] = (init) => {
      const body = JSON.parse(String(init.body)) as { items: MenuItemNode[] }
      puts.push({ id, items: body.items })
      const menu = menus.find((m) => m.id === id)!
      menu.items = body.items
      return ok(menu)
    }
  }
  return { routesMap, puts, posts }
}

/* ---------------------------------------------------------------- the Menu element's form */

function setup(element: Element, permissions = ['storefront.view', 'storefront.manage', 'media.manage']) {
  const api = menusApi()
  mockApi({ 'GET /auth/me': ok(makeCurrentUser({ permissions })), ...api.routesMap })
  const onChange = vi.fn()
  const onCommand = vi.fn<(cmd: InspectorCommand) => void>()
  function Harness() {
    const [current, setCurrent] = useState<BuilderNode>(element)
    return (
      <Inspector
        content={{ schema_version: 1, sections: [sectionWith(current as Element)] } as BuilderContent}
        node={current}
        document={{ id: 'd-1', kind: 'header', key: 'header', title: 'Header', path: null, published: null }}
        registry={registry}
        locales={['en']}
        errors={[]}
        onChange={(next) => {
          onChange(next)
          setCurrent(next)
        }}
        onCommand={onCommand}
      />
    )
  }
  renderWithQuery(
    <MemoryRouter>
      <Harness />
    </MemoryRouter>,
  )
  return { ...api, user: userEvent.setup(), onCommand, lastProps: () => (onChange.mock.calls.at(-1)?.[0] as (Element & { props: Record<string, unknown> }) | undefined)?.props }
}

describe('page builder: the Menu element edits its menu', () => {
  it('opens the menu editor, adds a page from the palette, saves through the items API and tells the canvas', async () => {
    const { user, puts, onCommand } = setup(menuElement(MAIN))
    expect(await screen.findByText('Menus are shared: changes show everywhere this menu is used.')).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Edit menu items' }))
    const dialog = await screen.findByRole('dialog', { name: 'Menu items: Main' })
    expect(await within(dialog).findByRole('textbox', { name: 'Item 1 label' })).toHaveValue('Shoes')
    // Main navigation: top-level items may open a mega menu, with sub menus below them.
    expect(within(dialog).getByRole('switch', { name: 'Mega menu' })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Add a sub menu under Item 1' }))
    expect(within(dialog).getByRole('textbox', { name: 'Item 1.1 label' })).toHaveValue('')
    await user.click(within(dialog).getByRole('button', { name: 'Undo' }))

    await user.click(await within(dialog).findByRole('button', { name: 'Add About us to the menu' }))
    expect(within(dialog).getByRole('textbox', { name: 'Item 2 label' })).toHaveValue('About us')
    await user.click(within(dialog).getByRole('button', { name: 'Save items' }))

    await waitFor(() => expect(onCommand).toHaveBeenCalledWith({ type: 'menu-edited', menuId: MAIN }))
    expect(puts).toEqual([{ id: MAIN, items: [expect.objectContaining({ label: 'Shoes' }), expect.objectContaining({ type: 'page', label: 'About us', target_id: 'p-1' })] }])
    // Saved: closing does not ask.
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('asks before closing with unsaved changes', async () => {
    const { user, onCommand } = setup(menuElement(MAIN))
    await user.click(await screen.findByRole('button', { name: 'Edit menu items' }))
    const dialog = await screen.findByRole('dialog', { name: 'Menu items: Main' })
    await user.click(await within(dialog).findByRole('button', { name: 'Add About us to the menu' }))
    await user.keyboard('{Escape}')
    const confirm = await screen.findByRole('alertdialog', { name: 'Close without saving?' })
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('dialog', { name: 'Menu items: Main' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Close without saving' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(onCommand).not.toHaveBeenCalled()
  })

  it('"New menu" makes a menu in a free place, picks it for the element and edits it', async () => {
    const { user, posts, puts, onCommand, lastProps } = setup(menuElement(null))
    await user.click(await screen.findByRole('button', { name: 'New menu' }))
    const dialog = await screen.findByRole('dialog', { name: 'New menu' })
    // The header's menu: the main navigation is taken, the mobile menu comes next.
    expect(await within(dialog).findByRole('combobox', { name: 'Shown in' })).toHaveTextContent('Mobile menu')
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Mobile menu')
    await user.click(within(dialog).getByRole('button', { name: 'Create menu' }))

    await waitFor(() => expect(lastProps()).toMatchObject({ menu_id: NEW }))
    expect(posts).toEqual([{ name: 'Mobile menu', location: 'mobile' }])
    const editing = await screen.findByRole('dialog', { name: 'Menu items: Mobile menu' })
    await user.click(await within(editing).findByRole('button', { name: 'Add About us to the menu' }))
    await user.click(within(editing).getByRole('button', { name: 'Save items' }))
    await waitFor(() => expect(onCommand).toHaveBeenCalledWith({ type: 'menu-edited', menuId: NEW }))
    expect(puts).toEqual([{ id: NEW, items: [expect.objectContaining({ type: 'page', label: 'About us' })] }])
  })

  it('is read-only without storefront.manage', async () => {
    const { user } = setup(menuElement(MAIN), ['storefront.view'])
    await user.click(await screen.findByRole('button', { name: 'See menu items' }))
    const dialog = await screen.findByRole('dialog', { name: 'Menu items: Main' })
    expect(within(dialog).getByRole('textbox', { name: 'Item 1 label' })).toBeDisabled()
    expect(within(dialog).queryByTestId('menu-palette')).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Save items' })).not.toBeInTheDocument()
  })

  it('offers no "New menu" without storefront.manage', async () => {
    setup(menuElement(null), ['storefront.view'])
    expect(await screen.findByRole('combobox', { name: 'Menu' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New menu' })).not.toBeInTheDocument()
  })

  it('speaks Bangla', async () => {
    await setAdminLocale('bn')
    const { user } = setup(menuElement(MAIN))
    await user.click(await screen.findByRole('button', { name: 'মেনুর আইটেম সম্পাদনা করুন' }))
    expect(screen.getByText('মেনু সব জায়গায় এক: যেখানে যেখানে এই মেনু আছে, সব জায়গায় পরিবর্তন দেখাবে।')).toBeInTheDocument()
    const dialog = await screen.findByRole('dialog', { name: 'মেনুর আইটেম: Main' })
    expect(await within(dialog).findByRole('button', { name: 'About us মেনুতে যোগ করুন' })).toBeInTheDocument()
  })
})

describe('page builder: menus helpers', () => {
  it('finds the menu elements showing a menu and the free places for a new one', () => {
    const content = { schema_version: 1, sections: [sectionWith(menuElement(MAIN))] } as BuilderContent
    expect(elementsShowingMenu(content, MAIN)).toEqual(['e_menu01'])
    expect(elementsShowingMenu(content, NEW)).toEqual([])
    expect(freeMenuLocations(['main'], false)).toEqual(['mobile', 'footer_1', 'footer_2', 'footer_3'])
    expect(freeMenuLocations(['footer_1'], true)).toEqual(['footer_2', 'footer_3', 'main', 'mobile'])
  })
})

/* ---------------------------------------------------------------- the editor's canvas */

type ResolveBody = { elements: { id: string }[] }

describe('page builder: the canvas after a menu is saved', () => {
  it('resolves the menu element again although its props did not change', async () => {
    const user = userEvent.setup()
    const content = cloneSample()
    content.sections.push(sectionWith(menuElement(MAIN)))
    const api = menusApi()
    const resolves: ResolveBody[] = []
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish'] })),
      'GET /storefront/builder/documents/doc-1': ok(detail(content, 3)),
      'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
      'GET /storefront/builder/canvas-context': ok({ bootstrap: bootstrapFixture(), store_url: 'https://shop.test', locales: ['en'] }),
      'POST /storefront/builder/resolve': (init) => {
        resolves.push(JSON.parse(String(init.body)) as ResolveBody)
        return ok({ data: {}, media: {}, errors: {} })
      },
      'PUT /storefront/builder/documents/doc-1/draft': (init) => ok(detail(content, (JSON.parse(String(init.body)) as { revision: number }).revision + 1)),
      ...api.routesMap,
    })
    const menuResolves = () => resolves.filter((body) => body.elements.some((e) => e.id === 'e_menu01')).length

    renderRoutes(routes, '/storefront/builder/doc-1')
    expect(await screen.findByTitle(/Page canvas/)).toBeInTheDocument()
    await waitFor(() => expect(menuResolves()).toBeGreaterThan(0))
    const before = menuResolves()
    await user.click(screen.getByRole('button', { name: 'Layers' }))
    await user.click(within(screen.getByRole('tree', { name: 'Page layers' })).getByRole('button', { name: /^Menu/ }))
    const inspector = screen.getByRole('complementary', { name: 'Inspector' })
    await user.click(await within(inspector).findByRole('button', { name: 'Edit menu items' }))
    const dialog = await screen.findByRole('dialog', { name: 'Menu items: Main' })
    await user.click(await within(dialog).findByRole('button', { name: 'Add About us to the menu' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save items' }))

    await waitFor(() => expect(api.puts).toHaveLength(1))
    await waitFor(() => expect(menuResolves()).toBe(before + 1))
  })
})

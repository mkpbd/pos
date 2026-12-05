import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { nodeName } from './commands'
import { flattenLayers } from './layers'
import { searchLayers } from './layers-search'
import { detail, seedFullMode } from './test-helpers'

/* B22c §3: find an element by name or type in Layers. */

describe('searchLayers', () => {
  const rows = flattenLayers(cloneSample())
  const name = (row: (typeof rows)[number]) => nodeName(row.node)

  it('nothing typed: no filter', () => {
    expect(searchLayers(rows, '  ', name)).toBeNull()
  })

  it('matches the name (case-insensitive) and keeps the ancestors', () => {
    const found = searchLayers(rows, 'made FRESH', name)!
    expect(found.matches).toContain('e_heading')
    const heading = rows.find((r) => r.node.id === 'e_heading')!
    expect(found.shown.has(heading.parentId!)).toBe(true)
    const column = rows.find((r) => r.node.id === heading.parentId)!
    expect(found.shown.has(column.parentId!)).toBe(true)
    // Unrelated rows are hidden.
    expect(found.shown.has('e_button')).toBe(false)
  })

  it('matches the type, with or without the underscore', () => {
    expect(searchLayers(rows, 'product_grid', name)!.matches).toEqual(['e_grid'])
    // The words also find the section named after its first element.
    expect(searchLayers(rows, 'product grid', name)!.matches).toEqual(['s_products', 'e_grid'])
    expect(searchLayers(rows, 'zzz nothing', name)).toEqual({ matches: [], shown: new Set() })
  })
})

describe('Find in Layers', () => {
  function mockEditor() {
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish', 'media.manage'] })),
      'GET /storefront/builder/documents/doc-1': ok(detail(cloneSample(), 3)),
      'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
      'GET /storefront/builder/canvas-context': ok({ bootstrap: bootstrapFixture(), store_url: 'https://shop.test', locales: ['en'] }),
      'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
      'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
      'GET /storefront/fonts': ok({ fonts: [], limit: 4, max_bytes: 512000 }),
    })
  }

  async function openLayers() {
    const user = userEvent.setup()
    renderRoutes(routes, '/storefront/builder/doc-1')
    await screen.findByTitle(/Page canvas/)
    await user.click(screen.getByRole('button', { name: 'Layers' }))
    return user
  }

  const shownIds = () => within(screen.getByRole('tree')).queryAllByRole('treeitem').map((r) => r.dataset.testid!.replace('layer-', ''))

  beforeEach(() => seedFullMode())

  it('filters, highlights, shows the count; Enter cycles through the matches; Esc clears', async () => {
    mockEditor()
    const user = await openLayers()
    const all = shownIds().length
    const box = screen.getByRole('searchbox', { name: 'Find in layers' })
    await user.type(box, 'heading')
    const matches = searchLayers(flattenLayers(cloneSample()), 'heading', (row) => (row.kind === 'column' ? `Column ${row.columnNumber} of ${row.count}` : nodeName(row.node, { types: ELEMENT_REGISTRY } as never)))!.matches
    expect(matches.length).toBeGreaterThan(1)
    await waitFor(() => expect(screen.getByText(`${matches.length} found · Enter selects the next`)).toBeInTheDocument())
    expect(shownIds().length).toBeLessThan(all)
    for (const id of matches) expect(screen.getByTestId(`layer-${id}`)).toHaveAttribute('data-found', 'true')
    expect(screen.queryByTestId('layer-e_button')).not.toBeInTheDocument()

    await user.keyboard('{Enter}')
    expect(screen.getByTestId(`layer-${matches[0]}`)).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText(`${matches.length} found · 1 of ${matches.length}`)).toBeInTheDocument()
    await user.keyboard('{Enter}')
    expect(screen.getByTestId(`layer-${matches[1]}`)).toHaveAttribute('aria-selected', 'true')
    // The focus stays in the box.
    expect(box).toHaveFocus()

    await user.keyboard('{Escape}')
    expect(box).toHaveValue('')
    expect(shownIds()).toHaveLength(all)
  })

  it('says when nothing is found', async () => {
    mockEditor()
    const user = await openLayers()
    await user.type(screen.getByRole('searchbox', { name: 'Find in layers' }), 'no such thing')
    expect(await screen.findByText('Nothing found')).toBeInTheDocument()
    expect(shownIds()).toHaveLength(0)
  })

  it('Ctrl+F in the Layers panel focuses the box', async () => {
    mockEditor()
    const user = await openLayers()
    screen.getByTestId('layer-e_heading').querySelector<HTMLButtonElement>('[data-layer-id]')!.focus()
    await user.keyboard('{Control>}f{/Control}')
    expect(screen.getByRole('searchbox', { name: 'Find in layers' })).toHaveFocus()
  })
})

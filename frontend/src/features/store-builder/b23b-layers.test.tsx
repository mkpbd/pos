import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { flattenLayers, visibleLayers } from './layers'
import { detail, seedFullMode } from './test-helpers'

/* B23b: Layers collapse, single-column rows, and the tree's aria (level / set size / place). */

const ids = (rows: { node: { id: string } }[]) => rows.map((r) => r.node.id)
const onlyColumn = (row: { count: number }) => row.count === 1

describe('visibleLayers (B23b)', () => {
  it('drops a section’s only column and lifts its elements one level', () => {
    const { rows, info } = visibleLayers(flattenLayers(cloneSample()), new Set(), onlyColumn)
    expect(ids(rows)).not.toContain('c_hero')
    expect(ids(rows)).toContain('c_story_text')
    expect(info.get('e_slider')).toMatchObject({ level: 2, setSize: 1, posInSet: 1, expandable: false })
    expect(info.get('e_heading')).toMatchObject({ level: 3, setSize: 3, posInSet: 1 })
    expect(info.get('s_story')).toMatchObject({ level: 1, setSize: 5, posInSet: 2, expandable: true, expanded: true })
    // The inner row keeps its three columns (the third one is empty: not expandable).
    expect(info.get('c_feat_c')).toMatchObject({ level: 3, setSize: 3, posInSet: 3, expandable: false })
  })

  it('hides the descendants of collapsed rows; the set sizes stay those of the whole tree', () => {
    const { rows, info } = visibleLayers(flattenLayers(cloneSample()), new Set(['s_story', 'e_row']), onlyColumn)
    expect(ids(rows)).not.toContain('c_story_text')
    expect(ids(rows)).not.toContain('e_heading')
    expect(ids(rows)).not.toContain('c_feat_a')
    expect(info.get('s_story')).toMatchObject({ expandable: true, expanded: false })
    expect(info.get('e_row')).toMatchObject({ level: 2, expandable: true, expanded: false })
    expect(info.get('s_hidden')).toMatchObject({ setSize: 5, posInSet: 5 })
  })

  it('a collapsed id on a row that is not shown never hides its children', () => {
    const { rows } = visibleLayers(flattenLayers(cloneSample()), new Set(['c_hero']), onlyColumn)
    expect(ids(rows)).toContain('e_slider')
  })
})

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
  // The left tabs or (B23b) the icon rail.
  await user.click(screen.queryByRole('button', { name: 'Layers' }) ?? screen.getByRole('button', { name: /^Layers/ }))
  return user
}

const row = (id: string) => screen.getByTestId(`layer-${id}`)
const rowButton = (id: string) => row(id).querySelector<HTMLButtonElement>('[data-layer-id]')!

beforeEach(() => seedFullMode())

describe('Layers panel collapse (B23b)', () => {
  it('collapses with the chevron or ←, opens with →, and tells the tree its size', async () => {
    mockEditor()
    const user = await openLayers()
    const tree = screen.getByRole('tree')
    expect(row('s_story')).toHaveAttribute('aria-expanded', 'true')
    expect(row('s_story')).toHaveAttribute('aria-setsize', '5')
    expect(row('s_story')).toHaveAttribute('aria-posinset', '2')
    expect(row('e_slider')).toHaveAttribute('aria-level', '2')
    expect(within(tree).queryByTestId('layer-c_hero')).toBeNull()

    await user.click(screen.getByTestId('layer-toggle-s_story'))
    expect(row('s_story')).toHaveAttribute('aria-expanded', 'false')
    expect(within(tree).queryByTestId('layer-e_heading')).toBeNull()

    await user.click(rowButton('s_story'))
    await user.keyboard('{ArrowRight}')
    expect(row('s_story')).toHaveAttribute('aria-expanded', 'true')
    expect(row('e_heading')).toBeInTheDocument()
    await user.keyboard('{ArrowLeft}')
    expect(row('s_story')).toHaveAttribute('aria-expanded', 'false')
  })

  it('selecting a row inside a collapsed section opens it', async () => {
    mockEditor()
    const user = await openLayers()
    await user.click(screen.getByTestId('layer-toggle-s_features'))
    expect(screen.queryByTestId('layer-e_row')).toBeNull()
    await user.click(rowButton('s_features'))
    // ↓ with the page focused (as from the canvas) selects the section's next row: its inner row.
    ;(document.activeElement as HTMLElement).blur()
    await user.keyboard('{ArrowDown}{ArrowDown}')
    await waitFor(() => expect(row('s_features')).toHaveAttribute('aria-expanded', 'true'))
    expect(row('e_row')).toHaveAttribute('aria-selected', 'true')
  })

  it('remembers the collapsed rows of the page when Layers opens again', async () => {
    mockEditor()
    const user = await openLayers()
    // (The memory is per page for the session: an earlier test may have left it collapsed.)
    if (row('s_story').getAttribute('aria-expanded') === 'true') await user.click(screen.getByTestId('layer-toggle-s_story'))
    await user.click(screen.queryByRole('button', { name: 'Add' }) ?? screen.getByRole('button', { name: /^Add/ }))
    await user.click(screen.queryByRole('button', { name: 'Layers' }) ?? screen.getByRole('button', { name: /^Layers/ }))
    expect(row('s_story')).toHaveAttribute('aria-expanded', 'false')
  })
})

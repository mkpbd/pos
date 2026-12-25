import { screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RequireAuth } from '@/features/auth/components/route-guards'
import type { BuilderPage } from '@/storefront/builder/types'
import { catalogManager } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { AppCanvasCtx, AppPage, isComplete, type AppPageParts } from './app-page'
import { definePage } from './define-page'
import { lightGrounds } from './light-grounds'
import { designedFields, designedView } from './part-view'

const testPage = definePage({
  id: 'test.page',
  title: 'customers.title',
  route: '/test',
  permission: 'customers.view',
  parts: {
    list: { label: 'appDesigns.part.filters', class: 'functional', required: true, was: ['old_list'], fields: { a: { label: 'customers.title', required: true }, b: { label: 'customers.title', was: ['bee'], width: true }, c: { label: 'customers.title', words: false } } },
    extra: { label: 'appDesigns.part.tabs', class: 'functional' },
  },
})
const list = testPage.parts.list
const el = (part: string, fields: unknown = []) => ({ id: `e_${part.replaceAll(/\W/g, '')}`, type: 'app_part', props: { part, fields }, style: {}, translations: {} })
const design = (...elements: unknown[]) =>
  ({ document: { id: 'd', key: 'app:test.page', title: '', version: 1, source: 'published' }, sections: [{ id: 's_1', type: 'section', props: {}, style: {}, columns: [{ id: 'c_1', width: { base: 100 }, elements }] }], media: {}, data: {} }) as unknown as BuilderPage

afterEach(() => vi.restoreAllMocks())

describe('a part\'s fields by a design', () => {
  const stored = (...fields: Record<string, unknown>[]) => fields.map((field) => ({ label: '', hidden: false, width: null, ...field }))

  it('reads earlier ids, drops unknown ones, puts missing ones in their usual place and keeps needed ones shown', () => {
    expect(designedFields(list, stored({ id: 'bee', label: 'Bee', width: 90 }, { id: 'gone' }, { id: 'a', hidden: true })).map((field) => [field.id, field.label, field.hidden, field.width])).toEqual([
      ['b', 'Bee', false, 90],
      ['c', '', false, null],
      ['a', '', false, null],
    ])
  })

  it('takes no words for a field without words, no width for one without width, and no broken values', () => {
    expect(designedFields(list, stored({ id: 'a', width: 90 }, { id: 'b', width: 5 }, { id: 'c', label: 'Sea' }, { id: 'b' }, { id: 4 }))).toEqual([
      { id: 'a', label: '', hidden: false, width: null },
      { id: 'b', label: '', hidden: false, width: null },
      { id: 'c', label: '', hidden: false, width: null },
    ])
    for (const broken of [null, 'x', {}, [null, 3]]) expect(designedFields(list, broken).map((field) => field.id)).toEqual(['a', 'b', 'c'])
  })

  it('a column the page adds later stands beside its usual neighbour', () => {
    const view = designedView(list, stored({ id: 'c' }, { id: 'a' }, { id: 'b', hidden: true }), false)
    const columns = ['a', 'new', 'b', 'c'].map((id) => ({ id, head: id, cell: () => id }))
    expect(view.columns(columns).map((column) => column.id)).toEqual(['c', 'a', 'new'])
  })
})

describe('AppPage', () => {
  function open(payload: BuilderPage, parts: AppPageParts<typeof testPage>, path = '/test') {
    mockApi({ 'GET /auth/me': ok({ ...catalogManager(), app_designs: { 'test.page': 1 } }), 'GET /app-designs/test.page': ok(payload) })
    return renderRoutes([{ element: <RequireAuth />, children: [{ path: '*', element: <AppPage page={testPage} parts={parts}>{(part) => <main>{part('list')}{part('extra')}</main>}</AppPage> }] }], path)
  }

  it('draws the original page when a part of the design cannot be drawn', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    open(design(el('test.page:list')), {
      list: (view) => {
        if (view.designed) throw new Error('broken')
        return <p>The list</p>
      },
      extra: () => <p>More</p>,
    })
    expect(await screen.findByText('The list')).toBeInTheDocument()
    expect(screen.getByText('More')).toBeInTheDocument()
    expect(screen.queryByTestId('app-design')).not.toBeInTheDocument()
    expect(log.mock.calls.flat().join(' ')).toContain('test.page')
  })

  it('finds a part by its earlier id, ignores one of another page, and draws nothing twice', async () => {
    open(design(el('test.page:old_list'), el('other.page:list'), el('test.page:nowhere')), { list: (view) => <p>{view.designed ? 'Designed list' : 'The list'}</p>, extra: () => <p>More</p> })
    expect(await screen.findByText('Designed list')).toBeInTheDocument()
    expect(screen.queryByText('More')).not.toBeInTheDocument()
  })

  it('knows whether a design holds what the page needs, inner rows included', () => {
    expect(isComplete(testPage, design(el('test.page:extra')))).toBe(false)
    expect(isComplete(testPage, design({ id: 'r_1', type: 'inner_row', columns: [{ id: 'c_2', elements: [el('test.page:old_list')] }] }))).toBe(true)
  })

  it('on the canvas draws what the canvas hands over, with every item clickable', async () => {
    mockApi({ 'GET /auth/me': ok(catalogManager()) })
    renderRoutes([
      {
        element: <RequireAuth />,
        children: [{ path: '*', element: <AppCanvasCtx value={{ page: 'test.page', content: <p>The draft</p> }}><AppPage page={testPage} parts={{ list: () => <p>The list</p>, extra: () => null }} frame={(content) => <section aria-label="frame">{content}</section>}>{(part) => part('list')}</AppPage></AppCanvasCtx> }],
      },
    ])
    expect(await screen.findByText('The draft')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'frame' })).toHaveTextContent('The draft')
    expect(screen.queryByText('The list')).not.toBeInTheDocument()
    expect(designedView(list, [], true).item('a')).toEqual({ 'data-builder-item': 'a' })
    expect(designedView(list, [], false).item('a')).toEqual({})
  })
})

describe('light grounds in the dark admin', () => {
  it('lists the nodes painted in a light colour of their own', () => {
    const painted = (id: string, color: string) => ({ id, style: { base: { background: { type: 'color', color } } } })
    expect(lightGrounds([{ ...painted('s_1', '#ffffff'), columns: [{ ...painted('c_1', '#101010'), elements: [painted('e_1', '#ffeeaa'), painted('e_2', 'theme:surface'), { id: 'e_3', style: {} }] }] }])).toEqual(['s_1', 'e_1'])
  })
})

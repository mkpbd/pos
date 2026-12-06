import type { DocumentSummary } from '../api'
import type { GlobalSummary } from '../global-api'
import { publishDependencies, publishInOrder, withRun, type PublishDependency } from './dependencies'

/* B24b: what else a page needs published, and the order it goes live in. */

const live = { version_id: 'v-1', number: 1, published_at: '2026-12-01T08:00:00Z' }
const summary = (over: Partial<DocumentSummary>): DocumentSummary => ({
  id: 'x', kind: 'page', key: 'x', title: 'X', schema_version: 1, draft_revision: 1, has_unpublished_changes: true, draft_updated_at: null, published: live, ...over,
})
const global = (over: Partial<GlobalSummary>): GlobalSummary => ({ ...summary({ kind: 'global' }), context: 'page', usage_count: 1, used_in: [], ...over }) as GlobalSummary

const documents = [
  summary({ id: 'hdr', kind: 'header', key: 'header' }),
  summary({ id: 'ftr', kind: 'footer', key: 'footer', has_unpublished_changes: false }),
  summary({ id: 'home', key: 'home' }),
]
const globals = [
  global({ id: 'g-new', title: 'Eid strip', published: null }),
  global({ id: 'g-same', title: 'Same', has_unpublished_changes: false }),
  global({ id: 'g-other', title: 'Not on this page' }),
]

describe('publish dependencies', () => {
  it('lists the changed theme, header and the global sections the page uses, in publish order', () => {
    const items = publishDependencies({ kind: 'page', theme: { changed: true, planned: false }, documents, globals, referenced: ['g-new', 'g-same'] })
    expect(items).toEqual([
      { id: 'theme', kind: 'theme', title: null, firstTime: false, blocked: null },
      { id: 'hdr', kind: 'header', title: null, firstTime: false, blocked: null },
      { id: 'g-new', kind: 'global', title: 'Eid strip', firstTime: true, blocked: null },
    ])
  })

  it('leaves out what has no changes, a header never published, and header / footer for documents the store does not frame', () => {
    expect(publishDependencies({ kind: 'page', theme: { changed: false, planned: false }, documents: [summary({ id: 'hdr', kind: 'header', published: null })], globals: [], referenced: [] })).toEqual([])
    const header = publishDependencies({ kind: 'header', theme: null, documents, globals, referenced: ['g-new'] })
    expect(header.map((i) => i.id)).toEqual(['g-new'])
    expect(publishDependencies({ kind: 'popup', theme: null, documents, globals, referenced: [] })).toEqual([])
    expect(publishDependencies({ kind: 'product_layout', theme: null, documents, globals, referenced: [] }).map((i) => i.id)).toEqual(['hdr'])
  })

  it('marks what waits for approval or a planned publish (it cannot be ticked)', () => {
    const items = publishDependencies({
      kind: 'page',
      theme: { changed: true, planned: true },
      documents: [summary({ id: 'hdr', kind: 'header', review: { id: 'r-1', status: 'pending', note: null, comment: null, submitted_by: null, submitted_at: null } })],
      globals: [global({ id: 'g-1', schedule: { id: 's-1', publish_at: '2026-12-24T03:00:00Z', status: 'pending', note: null, created_by: null } })],
      referenced: ['g-1'],
    })
    expect(items.map((i) => [i.id, i.blocked])).toEqual([['theme', 'planned'], ['hdr', 'review'], ['g-1', 'planned']])
  })
})

describe('publishInOrder', () => {
  const item = (id: string, kind: PublishDependency['kind']): PublishDependency => ({ id, kind, title: null, firstTime: false, blocked: null })

  it('publishes theme, header, footer, globals one by one', async () => {
    const order: string[] = []
    const statuses: string[] = []
    const result = await publishInOrder([item('g', 'global'), item('f', 'footer'), item('theme', 'theme'), item('h', 'header')], async (i) => void order.push(i.id), (id, status) => statuses.push(`${id}:${status}`))
    expect(result).toEqual({ ok: true })
    expect(order).toEqual(['theme', 'h', 'f', 'g'])
    expect(statuses).toEqual(['theme:busy', 'theme:done', 'h:busy', 'h:done', 'f:busy', 'f:done', 'g:busy', 'g:done'])
  })

  it('keeps what a run published listed (with its result) after the lists refresh', () => {
    expect(withRun([item('g', 'global')], [item('h', 'header'), item('theme', 'theme')]).map((i) => i.id)).toEqual(['theme', 'h', 'g'])
    expect(withRun([item('h', 'header')], [item('h', 'header')])).toHaveLength(1)
  })

  it('stops at the first failure: nothing after it is published', async () => {
    const order: string[] = []
    const failure = new Error('locked')
    const result = await publishInOrder([item('theme', 'theme'), item('h', 'header'), item('g', 'global')], async (i) => {
      order.push(i.id)
      if (i.id === 'h') throw failure
    }, () => {})
    expect(order).toEqual(['theme', 'h'])
    expect(result).toEqual({ ok: false, failed: item('h', 'header'), error: failure })
  })
})

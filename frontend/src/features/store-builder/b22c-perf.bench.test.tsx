import { writeFileSync } from 'node:fs'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { CanvasApp } from '@/storefront/builder/canvas/canvas-app'
import { envelope, type ParentMessage } from '@/storefront/builder/canvas/protocol'
import { createCanvasQueryClient } from '@/storefront/builder/canvas/query-client'
import { findSmallTargets } from '@/storefront/builder/canvas/touch-targets'
import { compileStyles } from '@/storefront/builder/compile-styles'
import { sampleMedia } from '@/storefront/builder/test-payload'
import type { BuilderNode } from '@/storefront/builder/types'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { bigDocument, countElements } from './big-document'
import { validateNode } from './inspector'
import { flattenLayers } from './layers'
import { runPageCheck } from './page-check'
import { layerButton, measure, mountBigEditor, settle, type Measure } from './perf-harness'
import { toRenderTree } from './render-tree'
import { setProps, walk } from './tree'

/*
 * B22c benchmark (opt-in: `PERF=1 npx vitest run b22c-perf`): the editor and the canvas on the big
 * document (60 sections, ~500 elements). Prints ms, commits (React <Profiler> on the Layers panel,
 * the inspector and the editor shell; `rows` = Layers rows drawn) and the canvas messages per
 * operation. Timings vary between machines — compare runs on the same one; the render budget
 * (b22c-render-budget.test.tsx) guards the counts in every run.
 */

vi.mock('./layers-panel', async (importOriginal) => {
  const { profiled } = await import('./perf-counters')
  const actual = await importOriginal<typeof import('./layers-panel')>()
  return { ...actual, LayersPanel: profiled(actual.LayersPanel, 'layers') }
})
vi.mock('./inspector', async (importOriginal) => {
  const { profiled } = await import('./perf-counters')
  const actual = await importOriginal<typeof import('./inspector')>()
  return { ...actual, Inspector: profiled(actual.Inspector, 'inspector') }
})
vi.mock('./toolbar', async (importOriginal) => {
  const { profiled } = await import('./perf-counters')
  const actual = await importOriginal<typeof import('./toolbar')>()
  return { ...actual, Toolbar: profiled(actual.Toolbar, 'shell') }
})
vi.mock('./canvas-frame', async (importOriginal) => {
  const { profiled } = await import('./perf-counters')
  const actual = await importOriginal<typeof import('./canvas-frame')>()
  return { ...actual, CanvasFrame: profiled(actual.CanvasFrame, 'canvas') }
})
vi.mock('./pages/editor-page', async (importOriginal) => {
  const { profiled } = await import('./perf-counters')
  const actual = await importOriginal<typeof import('./pages/editor-page')>()
  return { ...actual, StoreBuilderEditorPage: profiled(actual.StoreBuilderEditorPage, 'all') }
})
vi.mock('./element-icon', async (importOriginal) => {
  const { count } = await import('./perf-counters')
  const actual = await importOriginal<typeof import('./element-icon')>()
  return { ...actual, ElementIcon: (props: Parameters<typeof actual.ElementIcon>[0]) => (count('rows'), actual.ElementIcon(props)) }
})

const PERF = Boolean(process.env.PERF)

/** The first element of a type in a section of the big document. */
function firstOf(sectionId: string, type: string): string {
  let found = ''
  walk(bigDocument(), (node, info) => {
    if (!found && info.sectionId === sectionId && node.type === type) found = node.id
  })
  return found
}
const rows: string[] = []

function report(name: string, m: Measure, per = 1) {
  const c = m.commits
  const d = m.durations
  rows.push(`| ${name} | ${(m.ms / per).toFixed(1)} | ${[d.all, d.layers, d.inspector, d.shell, d.canvas].map((v) => ((v ?? 0) / per).toFixed(0)).join(' / ')} | ${((c.layers ?? 0) / per).toFixed(1)} | ${((c.rows ?? 0) / per).toFixed(0)} | ${((c.inspector ?? 0) / per).toFixed(1)} | ${((c.shell ?? 0) / per).toFixed(1)} | ${(m.messages / per).toFixed(2)} | ${(m.bytes / Math.max(1, m.messages) / 1024).toFixed(0)} KB |`)
}

function time(fn: () => void, runs = 5): number {
  fn()
  const start = performance.now()
  for (let i = 0; i < runs; i += 1) fn()
  return (performance.now() - start) / runs
}

describe.skipIf(!PERF)('B22c benchmark: big page', () => {
  afterAll(() => {
    const table = ['', '| Operation | ms | React ms: all / Layers / inspector / toolbar / canvas frame | Layers commits | rows drawn | inspector commits | shell commits | canvas msgs | KB / msg |', '|---|---|---|---|---|---|---|---|---|', ...rows].join('\n')
    // Vitest may keep console output quiet: PERF_OUT=<file> writes the table there too.
    if (process.env.PERF_OUT) writeFileSync(process.env.PERF_OUT, table)
    console.log(table)
  })

  it('editor: typing, selecting, moving, undo / redo', { timeout: 300_000 }, async () => {
    const doc = bigDocument()
    const mountStart = performance.now()
    const { sent } = await mountBigEditor(doc)
    await settle(50)
    rows.push(`| (mount + open Layers: ${(performance.now() - mountStart).toFixed(0)} ms, ${countElements(doc)} elements, ${flattenLayers(doc).length} layer rows) | | | | | | | |`)

    // Opening the Layers tab again (every row is drawn).
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Add' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await settle(50)
    report('open the Layers tab', await measure(sent, () => {
      fireEvent.mouseDown(screen.getByRole('button', { name: 'Layers' }))
      fireEvent.click(screen.getByRole('button', { name: 'Layers' }))
    }))

    // a. Typing 20 characters into a heading's text.
    const heading = firstOf('s30', 'heading')
    fireEvent.click(layerButton(heading))
    await settle(80)
    const field = within(screen.getByRole('complementary', { name: 'Inspector' })).getByLabelText(/Heading text/) as HTMLTextAreaElement
    let total: Measure = { ms: 0, commits: {}, durations: {}, messages: 0, bytes: 0 }
    for (const char of 'abcdefghijklmnopqrst') {
      const m = await measure(sent, () => void fireEvent.change(field, { target: { value: field.value + char } }))
      const add = (a: Record<string, number>, b: Record<string, number>) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, (a[k] ?? 0) + (b[k] ?? 0)]))
      total = { ms: total.ms + m.ms, messages: total.messages + m.messages, bytes: total.bytes + m.bytes, commits: add(total.commits, m.commits), durations: add(total.durations, m.durations) }
    }
    report('a. type 1 char (avg of 20)', total, 20)

    // b. Selecting another node.
    report('b. select another node', await measure(sent, () => void fireEvent.click(layerButton(firstOf('s31', 'text')))))

    // c. Moving a section one place down (Alt+↓ on its Layers row).
    fireEvent.click(layerButton('s20'))
    await settle(80)
    report('c. move a section (Alt+↓)', await measure(sent, () => void fireEvent.keyDown(layerButton('s20'), { key: 'ArrowDown', altKey: true })))

    // d. Undo and redo (Ctrl+Z / Ctrl+Shift+Z on the page).
    ;(document.activeElement as HTMLElement | null)?.blur()
    report('d. undo', await measure(sent, () => void fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })))
    report('d. redo', await measure(sent, () => void fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, shiftKey: true })))
  })

  it('canvas: first draw and prop changes', { timeout: 120_000 }, async () => {
    const doc = bigDocument()
    vi.spyOn(window, 'postMessage').mockImplementation(() => {})
    render(
      <QueryClientProvider client={createCanvasQueryClient()}>
        <MemoryRouter>
          <CanvasApp parent={window} origin={window.location.origin} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const send = (data: ParentMessage) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: window })))
    send({ type: 'init', bootstrap: bootstrapFixture(), locale: 'en' })
    await screen.findByRole('status')
    const frame = (content: typeof doc, selection: string | null): ParentMessage => ({
      type: 'render', sections: toRenderTree(content, { locale: 'en', now: Date.now(), reveal: null }), data: {}, media: sampleMedia, selection, hover: null, errors: [], device: 'desktop', pending: [], surroundings: 'page',
    })
    let start = performance.now()
    send(frame(doc, null))
    await screen.findByTestId('builder-page', {}, { timeout: 20_000 })
    const first = performance.now() - start
    const heading = firstOf('s30', 'heading')
    let content = doc
    start = performance.now()
    for (let i = 0; i < 10; i += 1) {
      content = setProps(content, heading, { text: `Changed heading ${i}` })
      send(frame(content, heading))
    }
    const change = (performance.now() - start) / 10
    expect(screen.getByText('Changed heading 9')).toBeInTheDocument()
    // FB's touch-target check (Mobile view) runs on every rects report, scrolling included.
    send({ ...frame(content, heading), device: 'mobile' } as ParentMessage)
    const touch = time(() => void findSmallTargets(document), 10)
    rows.push(
      `| e. canvas: first draw | ${first.toFixed(1)} | | | | | | | |`,
      `| e. canvas: one prop change (avg of 10) | ${change.toFixed(1)} | | | | | | | |`,
      `| e. canvas: touch-target scan per rects report (mobile; jsdom has no layout) | ${touch.toFixed(2)} | | | | | | | |`,
    )
  })

  it('pure functions on the big document', () => {
    const doc = bigDocument()
    const nodes: BuilderNode[] = []
    walk(doc, (node) => void nodes.push(node))
    const sections = toRenderTree(doc, { locale: 'en', now: Date.now(), reveal: null })
    const fns: [string, () => void][] = [
      ['toRenderTree (whole page)', () => void toRenderTree(doc, { locale: 'en', now: Date.now(), reveal: null })],
      // Every section a new object (what each frame was before B22c) vs. one section changed (the canvas now).
      ['compileStyles, every section new', () => void compileStyles(structuredClone(sections), { media: sampleMedia })],
      ['structuredClone of the sections (subtract from the row above)', () => void structuredClone(sections)],
      ['compileStyles, one section changed', () => void compileStyles(sections.map((s, i) => (i === 30 ? { ...s } : s)), { media: sampleMedia })],
      ['validateNode × every node', () => nodes.forEach((n) => validateNode(n))],
      ['runPageCheck (whole page)', () => void runPageCheck({ content: doc, document: { kind: 'page', key: 'home' }, theme: null, media: {} })],
      ['flattenLayers', () => void flattenLayers(doc)],
      ['structuredClone + JSON.stringify', () => void JSON.stringify(structuredClone(doc))],
    ]
    for (const [name, fn] of fns) rows.push(`| f. ${name} | ${time(fn).toFixed(2)} | | | | | | | |`)
  })
})

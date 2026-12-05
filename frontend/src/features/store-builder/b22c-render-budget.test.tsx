import { fireEvent, screen, within } from '@testing-library/react'
import { bigDocument } from './big-document'
import { layerButton, measure, mountBigEditor, settle, showLayer } from './perf-harness'
import { walk } from './tree'

/*
 * B22c render budget on the big page (60 sections, ~540 elements, 820 Layers rows): counts, not
 * milliseconds, so it holds on any machine. A keystroke in the inspector redraws one Layers row,
 * the inspector once and sends the canvas one render; selecting or moving redraws the rows that
 * changed. Typing stays one undo step. (Timings: b22c-perf.bench.test.tsx, PERF=1.)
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
// Every Layers row draws its element icon once: the icon count is the rows drawn.
vi.mock('./element-icon', async (importOriginal) => {
  const { count } = await import('./perf-counters')
  const actual = await importOriginal<typeof import('./element-icon')>()
  return { ...actual, ElementIcon: (props: Parameters<typeof actual.ElementIcon>[0]) => (count('rows'), actual.ElementIcon(props)) }
})

/** The section rows of Layers, top to bottom. */
const sectionOrder = () => screen.getAllByRole('treeitem').filter((row) => row.getAttribute('aria-level') === '1').map((row) => row.dataset.testid)

function firstOf(sectionId: string, type: string): string {
  let found = ''
  walk(bigDocument(), (node, info) => {
    if (!found && info.sectionId === sectionId && node.type === type) found = node.id
  })
  return found
}

describe('B22c render budget (big page)', () => {
  it('typing, selecting, moving and undo redraw only what changed', { timeout: 120_000 }, async () => {
    const { sent } = await mountBigEditor()
    await settle(50)
    // B23a: Layers draws the rows near the visible part only (820 rows on this page).
    expect(screen.getAllByRole('treeitem').length).toBeLessThan(80)

    const heading = firstOf('s30', 'heading')
    fireEvent.click(layerButton(heading))
    await settle(80)
    const field = within(screen.getByRole('complementary', { name: 'Inspector' })).getByLabelText(/Heading text/) as HTMLTextAreaElement
    const before = field.value

    // A keystroke: one Layers row (the heading's), one inspector render, one canvas message.
    for (const char of 'abcde') {
      const m = await measure(sent, () => void fireEvent.change(field, { target: { value: field.value + char } }))
      expect(m.commits.rows ?? 0).toBeLessThanOrEqual(1)
      expect(m.commits.layers ?? 0).toBeLessThanOrEqual(1)
      expect(m.commits.inspector ?? 0).toBeLessThanOrEqual(1)
      expect(m.messages).toBe(1)
    }
    expect(within(screen.getByTestId(`layer-${heading}`)).getByText(`${before}abcde`)).toBeInTheDocument()

    // Selecting another node: the old and the new row.
    const select = await measure(sent, () => void fireEvent.click(layerButton(firstOf('s31', 'text'))))
    expect(select.commits.rows ?? 0).toBeLessThanOrEqual(2)
    expect(select.messages).toBeLessThanOrEqual(1)

    // Moving a section one place (Alt+↓ on its row): the two sections that swap places.
    fireEvent.click(layerButton('s20'))
    await settle(80)
    const move = await measure(sent, () => void fireEvent.keyDown(layerButton('s20'), { key: 'ArrowDown', altKey: true }))
    expect(move.commits.rows ?? 0).toBeLessThanOrEqual(3)
    expect(move.messages).toBe(1)
    const order = sectionOrder()
    expect(order.indexOf('layer-s20')).toBe(order.indexOf('layer-s21') + 1)

    // Undo: the move goes back in one step, redrawing only those rows; then the typing, also one step.
    ;(document.activeElement as HTMLElement | null)?.blur()
    const undo = await measure(sent, () => void fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }))
    expect(undo.commits.rows ?? 0).toBeLessThanOrEqual(3)
    const restored = sectionOrder()
    expect(restored.indexOf('layer-s20')).toBe(restored.indexOf('layer-s21') - 1)
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    await settle()
    showLayer(heading)
    expect(within(screen.getByTestId(`layer-${heading}`)).getByText(before)).toBeInTheDocument()
  })
})

import { act, fireEvent, screen, within } from '@testing-library/react'
import type { Rect } from '@/storefront/builder/canvas/protocol'
import { bigDocument } from './big-document'
import { counters } from './perf-counters'
import { mountBigEditor, settle } from './perf-harness'

/*
 * B23a §1.4: dragging over the canvas reads the canvas's place on screen once per drag, works out
 * pointer moves once per frame and redraws the editor only when the drop place changes; the drop
 * still lands where the indicator showed.
 */

// The canvas frame draws again with the editor (the toolbar also ticks its own clock each second).
vi.mock('./canvas-frame', async (importOriginal) => {
  const { profiled } = await import('./perf-counters')
  const actual = await importOriginal<typeof import('./canvas-frame')>()
  return { ...actual, CanvasFrame: profiled(actual.CanvasFrame, 'canvas') }
})

/** A layout for the canvas: sections 400 px high, columns side by side, elements 60 px high. */
function fakeRects(doc: ReturnType<typeof bigDocument>): Record<string, Rect> {
  const nodes: Record<string, Rect> = {}
  doc.sections.forEach((section, i) => {
    nodes[section.id] = { x: 0, y: i * 400, w: 1000, h: 400 }
    const columns = (section as unknown as { columns: { id: string; elements: { id: string }[] }[] }).columns
    columns.forEach((column, j) => {
      const w = 1000 / columns.length
      nodes[column.id] = { x: j * w, y: i * 400, w, h: 400 }
      column.elements.forEach((element, k) => (nodes[element.id] = { x: j * w, y: i * 400 + k * 60, w, h: 60 }))
    })
  })
  return nodes
}

const frame = () => new Promise((resolve) => setTimeout(resolve, 20))

it('a drag over one place doesn’t redraw the editor, reads the canvas box once and drops there', { timeout: 60_000 }, async () => {
  const doc = bigDocument(3)
  const { fromCanvas } = await mountBigEditor(doc)
  await settle(50)
  fromCanvas({ type: 'rects', nodes: fakeRects(doc), scrollY: 0, height: 1200, viewport: { w: 1000, h: 800 } } as never)
  await settle(20)
  const canvas = screen.getByTitle(/Page canvas/)
  const box = vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ left: 300, top: 50, right: 1300, bottom: 850, width: 1000, height: 800, x: 300, y: 50, toJSON: () => ({}) } as DOMRect)
  fireEvent.mouseDown(screen.getByRole('button', { name: 'Add' }))
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  await settle(30)

  // A new heading from the Add panel over section 1, column 1, above its second element (canvas y 475).
  fireEvent.pointerDown(screen.getByTestId('add-heading'), { clientX: 100, clientY: 100, isPrimary: true, button: 0, pointerId: 1 })
  fireEvent.pointerMove(document, { clientX: 400, clientY: 525, isPrimary: true, pointerId: 1 })
  await settle(50)
  const redraws = counters.canvas?.commits ?? 0
  for (let i = 0; i < 20; i += 1) {
    await act(async () => {
      // Two pointer moves per frame, inside the same drop place.
      fireEvent.pointerMove(document, { clientX: 400 + i, clientY: 520 + (i % 10), isPrimary: true, pointerId: 1 })
      fireEvent.pointerMove(document, { clientX: 401 + i, clientY: 521 + (i % 10), isPrimary: true, pointerId: 1 })
      await frame()
    })
  }
  // Before B23a: one redraw per pointer move (40 here); now none from the moves (dnd-kit may draw it once while it measures).
  expect((counters.canvas?.commits ?? 0) - redraws).toBeLessThanOrEqual(1)
  expect(box).toHaveBeenCalledTimes(1)

  // Dropped straight after a move to another place (before that move's frame): it lands where the
  // pointer is — above the column's first element (canvas y 420), not where the indicator was.
  fireEvent.pointerMove(document, { clientX: 410, clientY: 470, isPrimary: true, pointerId: 1 })
  fireEvent.pointerUp(document, { clientX: 410, clientY: 470, isPrimary: true, pointerId: 1 })
  await settle(50)
  fireEvent.mouseDown(screen.getByRole('button', { name: 'Layers' }))
  fireEvent.click(screen.getByRole('button', { name: 'Layers' }))
  const rows = within(await screen.findByRole('tree', { name: 'Page layers' })).getAllByRole('treeitem').map((row) => row.dataset.testid)
  const at = rows.indexOf('layer-e1_0_0')
  expect(rows[at - 2]).toBe('layer-c1_0')
  const inserted = screen.getByTestId(rows[at - 1]!)
  expect(inserted).toHaveAttribute('aria-selected', 'true')
  expect(inserted.getAttribute('aria-label')).toMatch(/heading/i)
})

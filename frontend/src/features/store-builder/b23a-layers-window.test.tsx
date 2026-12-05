import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { bigDocument } from './big-document'
import { flattenLayers, LAYER_GROUP_HEADER_HEIGHT, LAYER_ROW_HEIGHT, layerOffsets, layerWindow } from './layers'
import { layerButton, mountBigEditor, settle, showLayer } from './perf-harness'
import { walk } from './tree'

/*
 * B23a §1.3: a long Layers list draws only the rows near what is on screen (plus the selected and
 * the dragged row), with spacers keeping its full height; keyboard moves, Find and scrolling still
 * reach every row.
 */

describe('layerOffsets / layerWindow', () => {
  const rows = flattenLayers(bigDocument())

  it('every row is one height; an A/B test line adds its own above a test’s first section', () => {
    const plain = layerOffsets(rows, new Set())
    expect(plain).toHaveLength(rows.length + 1)
    expect(plain.at(-1)).toBe(rows.length * LAYER_ROW_HEIGHT)
    const withHeader = layerOffsets(rows, new Set(['s1']))
    const s1 = rows.findIndex((row) => row.node.id === 's1')
    expect(withHeader[s1]).toBe(plain[s1])
    expect(withHeader[s1 + 1]).toBe(plain[s1 + 1]! + LAYER_GROUP_HEADER_HEIGHT)
    expect(withHeader.at(-1)).toBe(plain.at(-1)! + LAYER_GROUP_HEADER_HEIGHT)
  })

  it('draws the visible rows and the overscan on each side, never past the ends', () => {
    const offsets = layerOffsets(rows, new Set())
    expect(layerWindow(offsets, 0, 320, 5)).toEqual({ start: 0, end: 16 })
    expect(layerWindow(offsets, 100 * LAYER_ROW_HEIGHT, 320, 5)).toEqual({ start: 95, end: 116 })
    expect(layerWindow(offsets, offsets.at(-1)!, 320, 5)).toEqual({ start: rows.length - 6, end: rows.length })
    expect(layerWindow([0], 0, 320, 5)).toEqual({ start: 0, end: 0 })
  })
})

describe('Layers on a 2 000-row page', () => {
  const SECTIONS = 150
  const doc = bigDocument(SECTIONS)
  const all = flattenLayers(doc)
  const treeItems = () => screen.getAllByRole('treeitem')

  it('draws a bounded number of rows; scrolling, keys and Find reach the rest', { timeout: 120_000 }, async () => {
    expect(all.length).toBeGreaterThan(2000)
    const { tree } = await mountBigEditor(doc)
    await settle(50)

    // A window of rows, not 2 000; the spacers keep the list as tall as every row.
    expect(treeItems().length).toBeLessThan(60)
    const spacers = [...tree.querySelectorAll<HTMLElement>('li[role="none"]')].reduce((sum, li) => sum + Number.parseFloat(li.style.height), 0)
    expect(spacers + treeItems().length * LAYER_ROW_HEIGHT).toBe(all.length * LAYER_ROW_HEIGHT)
    expect(screen.queryByTestId('layer-s100')).not.toBeInTheDocument()

    // Scrolling far down draws the rows there instead.
    showLayer('s100', doc)
    expect(screen.getByTestId('layer-s100')).toBeInTheDocument()
    expect(screen.queryByTestId('layer-s1')).not.toBeInTheDocument()
    // Nothing selected: the first row stays drawn as the list's Tab stop.
    expect(screen.getByTestId('layer-s0')).toBeInTheDocument()
    expect(treeItems().length).toBeLessThan(60)

    // Arrow keys: the next row is selected and focused.
    fireEvent.click(layerButton('s100'))
    await settle(30)
    const next = all[all.findIndex((row) => row.node.id === 's100') + 1]!.node.id
    fireEvent.keyDown(layerButton('s100'), { key: 'ArrowDown' })
    await waitFor(() => expect(document.activeElement).toBe(layerButton(next)))
    expect(screen.getByTestId(`layer-${next}`)).toHaveAttribute('aria-selected', 'true')

    // The selected row stays drawn after scrolling back to the top (Tab and focus reach it).
    showLayer('s0', doc)
    expect(screen.getByTestId('layer-s0')).toBeInTheDocument()
    expect(within(screen.getByTestId(`layer-${next}`)).getAllByRole('button').find((b) => b.dataset.layerId === next)).toHaveAttribute('tabindex', '0')

    // Find: Shift+Enter goes to the last match, far down the list — its row is drawn, highlighted.
    let lastHeading = ''
    walk(doc, (node) => {
      if (node.type === 'heading') lastHeading = node.id
    })
    const search = screen.getByTestId('layers-search')
    fireEvent.change(search, { target: { value: 'heading' } })
    await act(async () => void fireEvent.keyDown(search, { key: 'Enter', shiftKey: true }))
    await settle(30)
    expect(screen.getByTestId(`layer-${lastHeading}`)).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId(`layer-${lastHeading}`)).toHaveAttribute('data-found', 'true')
    expect(treeItems().length).toBeLessThan(80)
  })
})

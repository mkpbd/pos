import type { Rect } from '@/storefront/builder/canvas/protocol'
import { BUILDER_LIMITS } from '@/storefront/builder/registry'
import { CHECKOUT_BOX_PARTS, CHECKOUT_BOX_PLACES, type CheckoutBoxPlace, type CheckoutFieldKind } from '@/storefront/builder/templates/checkout-parts'
import type { BuilderContent, Column, Element } from '@/storefront/builder/types'
import { elementOfType, endPlace, fieldsInBox, type BoxTarget } from './checkout-fields-edit'
import { GLOBAL_SECTION } from './global-sections'
import { ancestors, canDropInto, findNode, type DropTarget } from './tree'

/*
 * Where a drag over the canvas would land (B2), from the last `rects` the canvas reported: before
 * or after an element (by the elements' vertical midpoints), into an empty column, or a new section
 * between sections (in the gap, or within 16 px of a section's top or bottom edge). Sections are
 * only ever dropped between sections. Coordinates are canvas-viewport CSS pixels.
 */

/** B5: a template from the Templates tab drops like a section (between sections only). CB4 `fieldKind`: what a new own checkout input asks for. U1 `part`: which part of the application page. */
export type Dragged = { kind: 'new'; type: string; fieldKind?: CheckoutFieldKind; part?: string } | { kind: 'node'; id: string; type: string } | { kind: 'template'; id: string; type: 'section'; name: string }

/** `line`: a horizontal line (before / after an element); `vline`: a vertical one (beside a column); `box`: into an empty column. */
export type DropIndicator = { kind: 'line' | 'vline' | 'box'; rect: Rect }

/** CB4: `checkout-box`: an own checkout input inside a checkout part's box. */
export type DropResult = { target: DropTarget | BoxTarget; indicator: DropIndicator }

export const SECTION_EDGE = 16

const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h

/** B23a: the same drop place. */
export function sameTarget(a: DropTarget | BoxTarget, b: DropTarget | BoxTarget): boolean {
  if (a.kind === 'checkout-box') return b.kind === 'checkout-box' && a.place === b.place && a.before === b.before
  if (b.kind === 'checkout-box') return false
  if (a.kind === 'column') return b.kind === 'column' && a.columnId === b.columnId && a.index === b.index
  if (a.kind === 'beside') return b.kind === 'beside' && a.rowId === b.rowId && a.index === b.index
  return b.kind === 'new-section' && a.index === b.index
}

/** B23a: the same place and indicator — the editor keeps the old result (no redraw while the pointer stays in one slot). */
export function sameDrop(a: DropResult | null, b: DropResult | null): boolean {
  if (a === b) return true
  return !!a && !!b && a.indicator.kind === b.indicator.kind && sameRect(a.indicator.rect, b.indicator.rect) && sameTarget(a.target, b.target)
}

const visible = (rect: Rect | undefined): rect is Rect => rect !== undefined && rect.h > 0 && rect.w > 0

function contains(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h
}

function betweenSections(content: BuilderContent, rects: Record<string, Rect>, y: number, width: number): DropResult {
  const shown = content.sections.map((section, index) => ({ index, rect: rects[section.id] })).filter((entry): entry is { index: number; rect: Rect } => visible(entry.rect))
  if (shown.length === 0) {
    return { target: { kind: 'new-section', index: content.sections.length }, indicator: { kind: 'line', rect: { x: 0, y: 0, w: width, h: 0 } } }
  }
  const after = shown.find((entry) => entry.rect.y + entry.rect.h / 2 > y)
  if (after) return { target: { kind: 'new-section', index: after.index }, indicator: { kind: 'line', rect: { x: 0, y: after.rect.y, w: width, h: 0 } } }
  const last = shown[shown.length - 1]!
  return { target: { kind: 'new-section', index: last.index + 1 }, indicator: { kind: 'line', rect: { x: 0, y: last.rect.y + last.rect.h, w: width, h: 0 } } }
}

function pickColumn(columns: Column[], rects: Record<string, Rect>, x: number, y: number): Column | null {
  const shown = columns.filter((column) => visible(rects[column.id]))
  const inside = shown.find((column) => contains(rects[column.id]!, x, y))
  if (inside) return inside
  // Stacked or gapped columns: the nearest one.
  let best: { column: Column; distance: number } | null = null
  for (const column of shown) {
    const r = rects[column.id]!
    const dx = x < r.x ? r.x - x : x > r.x + r.w ? x - (r.x + r.w) : 0
    const dy = y < r.y ? r.y - y : y > r.y + r.h ? y - (r.y + r.h) : 0
    const distance = Math.hypot(dx, dy)
    if (!best || distance < best.distance) best = { column, distance }
  }
  return best?.column ?? null
}

/**
 * Beside a column of a row whose columns sit side by side: a new place among the columns. An
 * element alone in its column of this row moves its column when dropped on the left or right third
 * of a column; anything else goes beside only near a column's left or right edge (24 px), and only
 * while the row has room for one more column. Elsewhere it goes into the column.
 */
function besideColumn(content: BuilderContent, row: { id: string; columns: Column[] }, column: Column, rects: Record<string, Rect>, x: number, dragged: Dragged): DropResult | null {
  if (row.columns.length < 2 || dragged.kind === 'template') return null
  const rect = rects[column.id]
  if (!visible(rect)) return null
  // On a tablet or phone the columns may stack: one above the other is not "beside".
  const sideBySide = row.columns.some((other) => other.id !== column.id && visible(rects[other.id]) && Math.abs(rects[other.id]!.y - rect.y) < rect.h / 2)
  if (!sideBySide) return null
  const draggedRef = dragged.kind === 'node' ? { type: dragged.type, id: dragged.id } : { type: dragged.type }
  if (!canDropInto(content, draggedRef, column.id)) return null
  // Reordering inside a column (its elements side by side) never splits the dragged one off.
  if (dragged.kind === 'node' && column.elements.length > 1 && column.elements.some((e) => e.id === dragged.id)) return null
  const own = dragged.kind === 'node' ? row.columns.findIndex((c) => c.elements.length === 1 && c.elements[0]!.id === dragged.id) : -1
  // Moving a column (a lone element over a column with at most one element): its left or right third,
  // the middle third still drops into the column. Anything else: only near the edges.
  const edge = own !== -1 && column.elements.length <= 1 ? rect.w / 3 : Math.min(24, rect.w / 4)
  const side = x <= rect.x + edge ? 0 : x >= rect.x + rect.w - edge ? 1 : null
  if (side === null || (own === -1 && row.columns.length >= BUILDER_LIMITS.columnsPerRow)) return null
  const index = row.columns.indexOf(column) + side
  return { target: { kind: 'beside', rowId: row.id, index }, indicator: { kind: 'vline', rect: { x: side === 0 ? rect.x : rect.x + rect.w, y: rect.y, w: 0, h: rect.h } } }
}

function inColumn(content: BuilderContent, column: Column, rects: Record<string, Rect>, x: number, y: number, dragged: Dragged): DropResult | null {
  // Into an inner row under the pointer (one level; never an inner row into an inner row or itself).
  if (dragged.type !== 'inner_row') {
    for (const element of column.elements) {
      if (element.type !== 'inner_row' || (dragged.kind === 'node' && dragged.id === element.id)) continue
      const rect = rects[element.id]
      if (!visible(rect) || !contains(rect, x, y)) continue
      const row = element as Extract<Element, { type: 'inner_row' }>
      const inner = pickColumn(row.columns as Column[], rects, x, y)
      if (inner) return besideColumn(content, { id: row.id, columns: row.columns as Column[] }, inner, rects, x, dragged) ?? inColumn(content, inner, rects, x, y, dragged)
    }
  }
  const columnRect = rects[column.id]!
  const draggedRef = dragged.kind === 'node' ? { type: dragged.type, id: dragged.id } : { type: dragged.type }
  if (!canDropInto(content, draggedRef, column.id)) return null
  const shown = column.elements.map((element, index) => ({ index, rect: rects[element.id] })).filter((entry): entry is { index: number; rect: Rect } => visible(entry.rect))
  if (shown.length === 0) {
    return { target: { kind: 'column', columnId: column.id, index: column.elements.length }, indicator: { kind: 'box', rect: columnRect } }
  }
  // Elements side by side (a header's icons): reading order, left to right on each line.
  const sideBySide = shown.some((entry, i) => i > 0 && Math.abs(entry.rect.y - shown[i - 1]!.rect.y) < Math.min(entry.rect.h, shown[i - 1]!.rect.h) / 2)
  if (sideBySide) {
    const next = shown.find((entry) => y < entry.rect.y || (y <= entry.rect.y + entry.rect.h && x < entry.rect.x + entry.rect.w / 2))
    const upright = (r: Rect, atX: number): DropIndicator => ({ kind: 'vline', rect: { x: atX, y: r.y, w: 0, h: r.h } })
    if (next) return { target: { kind: 'column', columnId: column.id, index: next.index }, indicator: upright(next.rect, next.rect.x) }
    const end = shown[shown.length - 1]!
    return { target: { kind: 'column', columnId: column.id, index: end.index + 1 }, indicator: upright(end.rect, end.rect.x + end.rect.w) }
  }
  const before = shown.find((entry) => entry.rect.y + entry.rect.h / 2 > y)
  const line = (lineY: number): DropIndicator => ({ kind: 'line', rect: { x: columnRect.x, y: lineY, w: columnRect.w, h: 0 } })
  if (before) return { target: { kind: 'column', columnId: column.id, index: before.index }, indicator: line(before.rect.y) }
  const last = shown[shown.length - 1]!
  return { target: { kind: 'column', columnId: column.id, index: last.index + 1 }, indicator: line(last.rect.y + last.rect.h) }
}

/** A column (dragged from Layers) over the canvas: before or after a column of its own row. */
function columnPlace(content: BuilderContent, rects: Record<string, Rect>, x: number, y: number, columnId: string): DropResult | null {
  const info = findNode(content, columnId)
  const row = info?.parentId ? (findNode(content, info.parentId)?.node as { id: string; columns?: Column[] } | undefined) : undefined
  if (!row?.columns) return null
  const over = row.columns.find((column) => visible(rects[column.id]) && contains(rects[column.id]!, x, y))
  if (!over) return null
  const rect = rects[over.id]!
  const after = x >= rect.x + rect.w / 2
  return { target: { kind: 'beside', rowId: row.id, index: row.columns.indexOf(over) + (after ? 1 : 0) }, indicator: { kind: 'vline', rect: { x: after ? rect.x + rect.w : rect.x, y: rect.y, w: 0, h: rect.h } } }
}

/** CB4: this close to a box's top or bottom edge an own input goes above or below the box, not into it. */
const BOX_EDGE = 10

/**
 * CB4: an own input over a checkout part's box: between the standard fields and own inputs there
 * (`items`: where the canvas drew them). Over the whole form, its parts' boxes count the same.
 */
function inCheckoutBox(content: BuilderContent, rects: Record<string, Rect>, items: Record<string, Record<string, Rect>>, x: number, y: number, dragged: Dragged): DropResult | null {
  const whole = elementOfType(content, 'checkout_body')
  for (const part of CHECKOUT_BOX_PARTS) {
    const owner = whole?.id ?? elementOfType(content, part)?.id
    if (!owner) continue
    const box = whole ? items[owner]?.[part] : rects[owner]
    if (!visible(box) || !contains({ ...box, y: box.y + BOX_EDGE, h: box.h - 2 * BOX_EDGE }, x, y)) continue
    type Entry = { rect: Rect; place: CheckoutBoxPlace; own: string | null }
    const standard = (CHECKOUT_BOX_PLACES[part] as readonly CheckoutBoxPlace[]).map((place) => ({ rect: items[owner]?.[place], place, own: null }))
    const own = fieldsInBox(content, part).filter((field) => dragged.kind !== 'node' || field.id !== dragged.id).map((field) => ({ rect: rects[field.id], place: (field.props as { place: CheckoutBoxPlace }).place, own: field.id }))
    const line = (a: Rect, b: Rect) => Math.abs(a.y + a.h / 2 - (b.y + b.h / 2)) < Math.min(a.h, b.h) / 2
    const entries = [...standard, ...own].filter((entry): entry is Entry => visible(entry.rect)).sort((a, b) => (line(a.rect, b.rect) ? a.rect.x - b.rect.x : a.rect.y - b.rect.y))
    const beside = (entry: Entry) => entries.some((other) => other !== entry && line(entry.rect, other.rect))
    const at = entries.findIndex((entry) => y < entry.rect.y || (y <= entry.rect.y + entry.rect.h && (beside(entry) ? x < entry.rect.x + entry.rect.w / 2 : y < entry.rect.y + entry.rect.h / 2)))
    const next = at === -1 ? undefined : entries[at]
    const before = at === -1 ? entries.at(-1) : entries[at - 1]
    const target = next?.own
      ? { place: next.place, before: next.own }
      : { place: before?.own || (before && next) ? before.place : next ? CHECKOUT_BOX_PLACES[part][0]! : endPlace(part), before: null }
    const flat = (lineY: number): DropIndicator => ({ kind: 'line', rect: { x: box.x + 12, y: lineY, w: box.w - 24, h: 0 } })
    const indicator: DropIndicator = next
      ? beside(next) && before && line(before.rect, next.rect)
        ? { kind: 'vline', rect: { x: next.rect.x - 4, y: next.rect.y, w: 0, h: next.rect.h } }
        : flat(next.rect.y - 6)
      : flat(before ? before.rect.y + before.rect.h + 6 : box.y + box.h - 12)
    return { target: { kind: 'checkout-box', ...target }, indicator }
  }
  return null
}

export function computeDropTarget(content: BuilderContent, rects: Record<string, Rect>, point: { x: number; y: number }, dragged: Dragged, width: number, items: Record<string, Record<string, Rect>> = {}): DropResult | null {
  const { x, y } = point
  if (dragged.type === 'checkout_field') {
    const boxed = inCheckoutBox(content, rects, items, x, y, dragged)
    if (boxed) return boxed
  }
  if (dragged.type === 'section' || dragged.type === GLOBAL_SECTION) return betweenSections(content, rects, y, width)
  if (dragged.type === 'column') return dragged.kind === 'node' ? columnPlace(content, rects, x, y, dragged.id) : null

  const section = content.sections.find((s) => visible(rects[s.id]) && y >= rects[s.id]!.y && y <= rects[s.id]!.y + rects[s.id]!.h)
  if (!section) return betweenSections(content, rects, y, width)
  const rect = rects[section.id]!
  const index = content.sections.indexOf(section)
  if (rect.h > SECTION_EDGE * 4) {
    if (y - rect.y < SECTION_EDGE) return { target: { kind: 'new-section', index }, indicator: { kind: 'line', rect: { x: 0, y: rect.y, w: width, h: 0 } } }
    if (rect.y + rect.h - y < SECTION_EDGE) return { target: { kind: 'new-section', index: index + 1 }, indicator: { kind: 'line', rect: { x: 0, y: rect.y + rect.h, w: width, h: 0 } } }
  }
  // B9: a global section can't take elements here (it is edited in its own document): above or below it.
  if (!Array.isArray(section.columns)) return betweenSections(content, rects, y, width)
  const column = pickColumn(section.columns, rects, x, y)
  if (!column) return betweenSections(content, rects, y, width)
  return besideColumn(content, section, column, rects, x, dragged) ?? inColumn(content, column, rects, x, y, dragged)
}

/* ----------------------------------------------------------------------------------------------
 * Layers panel
 * -------------------------------------------------------------------------------------------- */

export type LayerPosition = 'before' | 'after' | 'inside'

/**
 * A drop on a row of the Layers tree. Sections go before / after a section (or the section of the
 * row); elements go before / after an element row, at the end of a column row, or at the top of a
 * section row's first column.
 */
export function layerDropTarget(content: BuilderContent, overId: string, half: 'top' | 'bottom', dragged: Dragged): { target: DropTarget; position: LayerPosition; rowId: string } | null {
  const info = findNode(content, overId)
  if (!info) return null
  if (dragged.kind === 'node' && dragged.id === overId) return null
  // A column: above or below another column of the same row (Layers lists a row's columns top to bottom).
  if (dragged.type === 'column') {
    const own = dragged.kind === 'node' ? findNode(content, dragged.id) : null
    if (!own || info.kind !== 'column' || info.parentId !== own.parentId) return null
    return { target: { kind: 'beside', rowId: info.parentId!, index: half === 'top' ? info.index : info.index + 1 }, position: half === 'top' ? 'before' : 'after', rowId: overId }
  }
  if (dragged.type === 'section' || dragged.type === GLOBAL_SECTION) {
    const index = content.sections.findIndex((section) => section.id === info.sectionId)
    if (info.kind === 'section') return { target: { kind: 'new-section', index: half === 'top' ? index : index + 1 }, position: half === 'top' ? 'before' : 'after', rowId: overId }
    return { target: { kind: 'new-section', index: index + 1 }, position: 'after', rowId: info.sectionId }
  }
  const ref = dragged.kind === 'node' ? { type: dragged.type, id: dragged.id } : { type: dragged.type }
  if (info.kind === 'element') {
    const target: DropTarget = { kind: 'column', columnId: info.parentId!, index: half === 'top' ? info.index : info.index + 1 }
    if (!canDropInto(content, ref, info.parentId!)) return null
    // Not into itself (an inner row's own columns).
    if (dragged.kind === 'node' && ancestors(content, overId).includes(dragged.id)) return null
    return { target, position: half === 'top' ? 'before' : 'after', rowId: overId }
  }
  if (info.kind === 'column') {
    if (!canDropInto(content, ref, overId)) return null
    if (dragged.kind === 'node' && ancestors(content, overId).includes(dragged.id)) return null
    return { target: { kind: 'column', columnId: overId, index: (info.node as Column).elements.length }, position: 'inside', rowId: overId }
  }
  const first = (info.node as { columns?: Column[] }).columns?.[0]
  // B9: beside a global section, never into it.
  if (!first) return { target: { kind: 'new-section', index: half === 'top' ? info.index : info.index + 1 }, position: half === 'top' ? 'before' : 'after', rowId: overId }
  if (half === 'top') return { target: { kind: 'new-section', index: info.index }, position: 'before', rowId: overId }
  return { target: { kind: 'column', columnId: first.id, index: 0 }, position: 'inside', rowId: overId }
}


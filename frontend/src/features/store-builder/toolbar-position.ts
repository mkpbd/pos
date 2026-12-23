const TOOLBAR_HEIGHT = 34

type Box = { x: number; y: number; w: number; h: number }

const inside = (a: Box, b: Box) => a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.w <= b.x + b.w + 0.5 && a.y + a.h <= b.y + b.h + 0.5

/**
 * The page's own items (text, buttons, pictures…): the boxes with no other box inside them, so
 * not the sections, columns and inner rows that hold them. The toolbar tries not to cover these.
 * R1: `ink` — what each node actually draws (from the canvas); an item counts as its ink when
 * known, so the empty right side of a left-aligned heading is free space.
 */
export function leafRects(rects: Record<string, Box>, ink: Record<string, Box> = {}): Box[] {
  // A column holding one item often has that item's exact box: count the box once (the later id, the item, wins).
  const unique = new Map<string, [string, Box]>()
  for (const [id, r] of Object.entries(rects)) if (r.w > 0 && r.h > 0) unique.set(`${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.w)},${Math.round(r.h)}`, [id, r])
  const list = [...unique.values()]
  return list.filter(([, outer]) => !list.some(([, r]) => r !== outer && r.w * r.h < outer.w * outer.h && inside(r, outer))).map(([id, r]) => ink[id] ?? r)
}

/**
 * Where the selected node's mini toolbar goes (overlay pixels): above the node when there is room;
 * else just below it when that is still on screen; else inside it at the top-right corner — so a
 * section at the very top of the page doesn't get the toolbar over its first heading.
 *
 * `items` (from leafRects, canvas pixels): how much of each item the toolbar would hide, counted
 * as shares of each item (a strip of a wide heading counts less than a whole small button).
 * - Above hides part of another item and below hides less than half as much — the copies just
 *   made by Duplicate sit right under their originals — it goes below. R5: the R1 spot, right of
 *   the node's own words in its top row, is weighed too when it fits inside the node; whichever
 *   hides less wins, below on a tie.
 * - R1: no room above (the page's first item) and below hides part of the next item, while the
 *   node's top row, right of its own content (a left-aligned heading's empty right side, or the
 *   margin beside it), hides none of the node's content and less than half as much of the
 *   others — it goes there.
 * - R6: above hides part of another item and neither below nor beside the words hides clearly less
 *   (a new Image right under a heading: no words to sit beside, the next item or the screen's end
 *   below) — it sits in the node's top-right corner, over the node itself, when `words` (each
 *   item's words, canvas pixels) shows no words of the node there, the node is taller than the
 *   toolbar and holds it across, and it hides less than half as much of the others. Over a
 *   picture, never over words; without `words` (an older canvas) never over the node.
 * - R7: no room above (the canvas's top edge), below hides part of the next item and there is no
 *   room beside the words (they fill the top row) — it sits in the node's own top-right corner, over
 *   its words, when the node is taller than the toolbar and that hides less than half as much of the
 *   others. The selected node is outlined and its text is in the inspector; the next item is not.
 * - R12: above hides part of another item and neither the R5 nor the R6 spot helps (a thin item such as a
 *   Divider has no words to sit beside and no height to sit over) — it stays above but slides to the
 *   node's right edge, when that hides less than half as much (a short heading's words end on the left).
 * - R18: no room above, below hides part of the next item, and neither the spot beside the words nor
 *   R7's corner helps (a one-line heading at the canvas's top edge on a laptop: its words fill too much
 *   of the row, and it is thinner than the toolbar) — it stays below but slides to the node's right
 *   edge, when that hides less than half as much (the next item's words end on the left).
 * Items holding the node never count; the node's own content only decides whether the corner is free.
 */
export function toolbarPosition(node: Box, scale: number, area: { w: number; h: number }, toolbarWidth: number, items: readonly Box[] = [], words?: readonly Box[]) {
  const x = node.x * scale
  const y = node.y * scale
  const w = node.w * scale
  const h = node.h * scale
  const maxLeft = Math.max(0, area.w - toolbarWidth)
  const clampLeft = (left: number) => Math.max(0, Math.min(left, maxLeft))
  const above = { left: clampLeft(x), top: y - TOOLBAR_HEIGHT }
  const below = { left: clampLeft(x), top: y + h + 2 }
  const cornerTop = Math.max(0, y + 2)
  // R1: just right of the node's own content in that top row (its words end there), if further right than the corner.
  const ownRight = items.reduce((m, r) => (inside(r, node) && r.y * scale < cornerTop + TOOLBAR_HEIGHT && (r.y + r.h) * scale > cornerTop ? Math.max(m, (r.x + r.w) * scale + 6) : m), -Infinity)
  const corner = { left: clampLeft(Math.max(x + w - toolbarWidth - 2, ownRight)), top: cornerTop }
  const fitsAbove = y >= TOOLBAR_HEIGHT + 2
  const fitsBelow = y + h + 2 + TOOLBAR_HEIGHT <= area.h
  // The share of box r (canvas pixels) the toolbar at `at` hides.
  const overlap = (at: { left: number; top: number }, r: Box) => {
    const dx = Math.min(at.left + toolbarWidth, (r.x + r.w) * scale) - Math.max(at.left, r.x * scale)
    const dy = Math.min(at.top + TOOLBAR_HEIGHT, (r.y + r.h) * scale) - Math.max(at.top, r.y * scale)
    return dx > 0 && dy > 0 ? (dx * dy) / (r.w * r.h * scale * scale) : 0
  }
  // `own`: the node's own content counts too (the corner sits on the node).
  const covered = (at: { left: number; top: number }, own = false) =>
    items.reduce((sum, r) => {
      const holds = inside(node, r) && !inside(r, node)
      if (holds || (!own && inside(r, node))) return sum
      // How much of each item it hides, not pixels: a whole small button counts more than a strip of a wide heading.
      return sum + overlap(at, r)
    }, 0)
  // Never over the node's own content (what is being edited): the corner only when it is empty there.
  const side = () => {
    const others = covered(corner)
    return covered(corner, true) - others < 0.01 ? others : Infinity
  }
  if (items.length > 0 && fitsAbove) {
    const up = covered(above)
    if (up > 0) {
      // R5: below or beside the node's words, whichever hides less (below on a tie).
      const down = fitsBelow ? covered(below) : Infinity
      // Only beside words in the node's top row, and inside the node — not off in the margin, apart from it.
      const beside = ownRight > -Infinity && corner.left + toolbarWidth <= x + w + 0.5 ? side() : Infinity
      if (Math.min(down, beside) < up / 2) return down <= beside ? below : corner
      // R6: over the node's own picture (or empty space), never its words — the plain top-right corner.
      const over = { left: clampLeft(x + w - toolbarWidth - 2), top: cornerTop }
      const across = over.left >= x - 0.5 && over.left + toolbarWidth <= x + w + 0.5 && h >= TOOLBAR_HEIGHT + 8
      const wordless = words !== undefined && !words.some((r) => inside(r, node) && overlap(over, r) > 0)
      if (across && wordless && covered(over) < up / 2) return over
      // R12: still above, slid to the node's right edge (a Divider under a short heading: the heading's words end on the left).
      const aboveRight = { left: clampLeft(x + w - toolbarWidth), top: above.top }
      if (aboveRight.left > above.left && covered(aboveRight) < up / 2) return aboveRight
    }
  }
  if (fitsAbove) return above
  if (fitsBelow) {
    if (items.length > 0) {
      const down = covered(below)
      if (down > 0 && side() < down / 2) return corner
      // R7: no room above or beside the words (a heading whose words fill its top row, at the canvas's top edge):
      // over the node's own top-right corner rather than the next item, if the node is taller than the toolbar.
      const over = { left: clampLeft(x + w - toolbarWidth - 2), top: cornerTop }
      if (down > 0 && h >= TOOLBAR_HEIGHT + 4 && covered(over) < down / 2) return over
      // R18: still below, slid to the node's right edge (the first heading on a laptop: the text's words end on the left).
      const belowRight = { left: clampLeft(x + w - toolbarWidth), top: below.top }
      if (down > 0 && belowRight.left > below.left && covered(belowRight) < down / 2) return belowRight
    }
    return below
  }
  return corner
}

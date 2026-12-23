const TOOLBAR_HEIGHT = 34

type Box = { x: number; y: number; w: number; h: number }

const inside = (a: Box, b: Box) => a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.w <= b.x + b.w + 0.5 && a.y + a.h <= b.y + b.h + 0.5

/**
 * The page's own items (text, buttons, pictures…): the boxes with no other box inside them, so
 * not the sections, columns and inner rows that hold them. The toolbar tries not to cover these.
 */
export function leafRects(rects: Record<string, Box>): Box[] {
  // A column holding one item often has that item's exact box: count the box once.
  const unique = new Map<string, Box>()
  for (const r of Object.values(rects)) if (r.w > 0 && r.h > 0) unique.set(`${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.w)},${Math.round(r.h)}`, r)
  const list = [...unique.values()]
  return list.filter((outer) => !list.some((r) => r !== outer && r.w * r.h < outer.w * outer.h && inside(r, outer)))
}

/**
 * Where the selected node's mini toolbar goes (overlay pixels): above the node when there is room;
 * else just below it when that is still on screen; else inside it at the top-right corner — so a
 * section at the very top of the page doesn't get the toolbar over its first heading.
 *
 * `items` (from leafRects, canvas pixels): when the toolbar above would hide part of another item
 * and below hides less than half as much (counted as shares of each item) — the copies just made
 * by Duplicate sit right under their originals — it goes below instead. Items in the selection or
 * holding it don't count.
 */
export function toolbarPosition(node: Box, scale: number, area: { w: number; h: number }, toolbarWidth: number, items: readonly Box[] = []) {
  const x = node.x * scale
  const y = node.y * scale
  const w = node.w * scale
  const h = node.h * scale
  const maxLeft = Math.max(0, area.w - toolbarWidth)
  const clampLeft = (left: number) => Math.max(0, Math.min(left, maxLeft))
  const above = { left: clampLeft(x), top: y - TOOLBAR_HEIGHT }
  const below = { left: clampLeft(x), top: y + h + 2 }
  const fitsAbove = y >= TOOLBAR_HEIGHT + 2
  const fitsBelow = y + h + 2 + TOOLBAR_HEIGHT <= area.h
  if (fitsAbove && fitsBelow && items.length > 0) {
    const others = items.filter((r) => !inside(r, node) && !inside(node, r))
    const covered = (at: { left: number; top: number }) =>
      others.reduce((sum, r) => {
        const dx = Math.min(at.left + toolbarWidth, (r.x + r.w) * scale) - Math.max(at.left, r.x * scale)
        const dy = Math.min(at.top + TOOLBAR_HEIGHT, (r.y + r.h) * scale) - Math.max(at.top, r.y * scale)
        // How much of each item it hides, not pixels: a whole small button counts more than a strip of a wide heading.
        return dx > 0 && dy > 0 ? sum + (dx * dy) / (r.w * r.h * scale * scale) : sum
      }, 0)
    const up = covered(above)
    if (up > 0 && covered(below) < up / 2) return below
  }
  if (fitsAbove) return above
  if (fitsBelow) return below
  return { left: clampLeft(x + w - toolbarWidth - 2), top: Math.max(0, y + 2) }
}

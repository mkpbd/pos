import type { Rect } from './protocol'

/** Things that draw beyond their text: pictures, media, fields, and links / buttons (often styled as buttons). */
const DRAWN = 'img,svg,video,iframe,canvas,picture,input,select,textarea,button,a,hr,[role="img"]'

/**
 * R1: what a node actually draws — the box around its text lines and drawn things (DRAWN), clipped
 * to the node's own box. A block heading's box spans the column; its words may not. Null when
 * nothing is measurable (no text, a line drawn by the node's own border, no Range boxes in this
 * browser): the editor then counts the whole box.
 */
export function inkOf(el: Element, box: DOMRect): Rect | null {
  return measure(el, box, true)
}

/**
 * R6: the box around a node's words only (no pictures, media or fields), clipped to its box; null
 * when it has none. The editor's toolbar may sit over a picture, never over words.
 */
export function wordsOf(el: Element, box: DOMRect): Rect | null {
  return measure(el, box, false)
}

function measure(el: Element, box: DOMRect, drawnToo: boolean): Rect | null {
  const doc = el.ownerDocument
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  const add = (k: DOMRect) => {
    if (k.width <= 0 || k.height <= 0) return
    left = Math.min(left, k.left)
    top = Math.min(top, k.top)
    right = Math.max(right, k.right)
    bottom = Math.max(bottom, k.bottom)
  }
  const range = doc.createRange()
  if (typeof range.getBoundingClientRect === 'function') {
    const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.nodeValue?.trim()) continue
      range.selectNodeContents(n)
      add(range.getBoundingClientRect())
    }
  }
  if (drawnToo) for (const drawn of Array.from(el.querySelectorAll(DRAWN))) add(drawn.getBoundingClientRect())
  const l = Math.max(left, box.left)
  const t = Math.max(top, box.top)
  const r = Math.min(right, box.right)
  const b = Math.min(bottom, box.bottom)
  return r - l > 0 && b - t > 0 ? { x: l, y: t, w: r - l, h: b - t } : null
}

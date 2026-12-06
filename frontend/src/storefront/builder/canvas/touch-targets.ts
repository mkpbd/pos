import type { CanvasMessage, SmallTarget } from './protocol'

/*
 * B22c: tap targets smaller than 44 × 44 px in the Mobile preview. After each drawn frame (with
 * the rects) the canvas finds the links, buttons and fields of the page's nodes drawn smaller
 * than that, reports them to the editor when the list changes (the page check lists them) and,
 * while the editor's "Show small tap targets" is on, outlines them (`data-b-small-tap`).
 * Links inside a sentence are left out (they can't grow without breaking the text).
 */

export const MIN_TAP = 44
const MAX_REPORTED = 60
const ATTR = 'data-b-small-tap'
const TAPPABLE = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="switch"], [role="radio"]'

/** The outline drawn while on (part of the canvas's editor CSS). */
export const SMALL_TAP_CSS = `[${ATTR}]{outline:2px dashed #ea580c !important;outline-offset:1px;background-color:rgba(234,88,12,.12)}`

const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim()

function what(el: Element): SmallTarget['what'] {
  if (el.matches('input, select, textarea, [role="checkbox"], [role="switch"], [role="radio"]')) return 'field'
  return el.matches('a, [role="link"]') ? 'link' : 'button'
}

/** A link in running text (the WCAG inline exception). */
function inSentence(el: HTMLElement): boolean {
  if (el.tagName !== 'A' || getComputedStyle(el).display !== 'inline') return false
  return clean(el.parentElement?.textContent).length > clean(el.textContent).length
}

/** The page's tap targets drawn smaller than 44 × 44 px, and their elements. */
export function findSmallTargets(doc: Document): { elements: HTMLElement[]; targets: SmallTarget[] } {
  const elements: HTMLElement[] = []
  const targets: SmallTarget[] = []
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>(TAPPABLE))) {
    // A node of the page (not the faded samples around it); a global section counts as its reference.
    const id = (el.closest<HTMLElement>('[data-b-global]') ?? el.closest<HTMLElement>('[data-b]'))?.dataset.b
    // B24b: not the dimmed store header / footer around a page (nor its chip).
    if (!id || el.parentElement?.closest(TAPPABLE) || el.closest('[data-canvas-chrome]')) continue
    const r = el.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0 || (r.width >= MIN_TAP && r.height >= MIN_TAP) || inSentence(el)) continue
    elements.push(el)
    if (targets.length < MAX_REPORTED) {
      const label = clean(el.getAttribute('aria-label')) || clean(el.textContent) || clean(el.getAttribute('placeholder')) || clean(el.getAttribute('title'))
      targets.push({ id, what: what(el), label: label.slice(0, 40), w: Math.round(r.width), h: Math.round(r.height) })
    }
  }
  return { elements, targets }
}

/** The canvas's touch-target state: `setOn` from the editor's message, `measure` after each drawn frame. */
export function createTouchTargets() {
  let on = false
  let last = ''
  return {
    setOn(value: boolean) {
      on = value
    },
    measure(doc: Document, post: (message: CanvasMessage) => void) {
      const marked = Array.from(doc.querySelectorAll(`[${ATTR}]`))
      // Phones only: the editor's Mobile view (the render's device).
      if (doc.documentElement.dataset.device !== 'mobile') {
        for (const el of marked) el.removeAttribute(ATTR)
        return
      }
      const { elements, targets } = findSmallTargets(doc)
      const small = new Set<Element>(elements)
      for (const el of marked) if (!on || !small.has(el)) el.removeAttribute(ATTR)
      if (on) for (const el of elements) el.setAttribute(ATTR, '')
      const key = JSON.stringify(targets)
      if (key === last) return
      last = key
      post({ type: 'small-targets', targets })
    },
  }
}

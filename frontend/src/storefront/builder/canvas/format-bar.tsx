import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { BoldIcon, ItalicIcon, LinkIcon, ListIcon, ListOrderedIcon, RemoveFormattingIcon, type LucideIcon } from 'lucide-react'
import { inkOf } from './ink'
import type { Rect } from './protocol'
import { formatState, type FormatCommand } from './text-edit'

/*
 * B10: the small format bar over a rich text field being edited on the canvas: bold, italic,
 * link (the editor asks for the address), bulleted and numbered list, clear formatting. Buttons
 * keep the text selection (no focus on mousedown); Ctrl+B / Ctrl+I / Ctrl+K (R16) work in the text as well.
 */

type Button = { command: FormatCommand | 'link'; label: string; icon: LucideIcon; state?: Exclude<FormatCommand, 'clear'>; key?: string }

const BUTTONS: readonly Button[] = [
  { command: 'bold', label: 'Bold', icon: BoldIcon, state: 'bold', key: 'B' },
  { command: 'italic', label: 'Italic', icon: ItalicIcon, state: 'italic', key: 'I' },
  { command: 'link', label: 'Link', icon: LinkIcon, key: 'K' },
  { command: 'insertUnorderedList', label: 'Bulleted list', icon: ListIcon, state: 'insertUnorderedList' },
  { command: 'insertOrderedList', label: 'Numbered list', icon: ListOrderedIcon, state: 'insertOrderedList' },
  { command: 'clear', label: 'Clear formatting', icon: RemoveFormattingIcon },
]

// R16: the buttons' tooltips name their keys (Ctrl+K: link, in the text as well).
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '')

const BAR_HEIGHT = 40
const GAP = 8
const EDGE = 4

/**
 * R10: where the bar goes (viewport pixels) for the edited text at `box`: above it on the left,
 * above on the right, below on the left, below on the right — the first that hides the least of
 * the other items (`items`: what each draws, as shares of each item), of those that fit on screen.
 * The right-hand spot sits beside a heading's words above a text; none fits → above, kept on screen.
 */
export function formatBarSpot(box: Rect, items: readonly Rect[], view: { w: number; h: number }, width: number) {
  const clampLeft = (left: number) => Math.max(EDGE, Math.min(left, view.w - width - EDGE))
  const above = box.y - BAR_HEIGHT - GAP
  const below = box.y + box.h + GAP
  const lefts = [...new Set([clampLeft(box.x), clampLeft(box.x + box.w - width)])]
  const spots = [
    ...(above >= EDGE ? lefts.map((left) => ({ top: above, left })) : []),
    ...(below + BAR_HEIGHT <= view.h - EDGE ? lefts.map((left) => ({ top: below, left })) : []),
  ]
  const covered = (at: { top: number; left: number }) =>
    items.reduce((sum, r) => {
      const dx = Math.min(at.left + width, r.x + r.w) - Math.max(at.left, r.x)
      const dy = Math.min(at.top + BAR_HEIGHT, r.y + r.h) - Math.max(at.top, r.y)
      return dx > 0 && dy > 0 ? sum + (dx * dy) / (r.w * r.h) : sum
    }, 0)
  let best: { top: number; left: number } | null = null
  let least = Infinity
  for (const spot of spots) {
    const hidden = covered(spot)
    if (hidden < least - 0.001) [best, least] = [spot, hidden]
  }
  return best ?? { top: Math.max(EDGE, Math.min(above >= EDGE ? above : below, view.h - BAR_HEIGHT - EDGE)), left: lefts[0]! }
}

/** The page's items other than the edited one (and what holds it), as what each draws. */
function otherItems(target: HTMLElement): Rect[] {
  const doc = target.ownerDocument
  const own = target.closest('[data-b]')
  return Array.from(doc.querySelectorAll<HTMLElement>('[data-b]'))
    .filter((el) => !el.querySelector('[data-b]') && el !== own && !el.contains(target) && !(own?.contains(el) ?? false))
    .flatMap((el) => {
      const r = el.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0 || r.bottom < 0 || r.top > window.innerHeight) return []
      return [inkOf(el, r) ?? { x: r.x, y: r.y, w: r.width, h: r.height }]
    })
}

type Props = {
  /** The element being edited (the bar sits above or below it, where it hides the least: R10). */
  target: HTMLElement
  onCommand: (command: FormatCommand) => void
  onLink: () => void
}

export function FormatBar({ target, onCommand, onLink }: Props) {
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  const bar = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState<Record<string, boolean>>({})

  useLayoutEffect(() => {
    const place = () => {
      const rect = target.getBoundingClientRect()
      const box = { x: rect.left, y: rect.top, w: rect.width, h: rect.height }
      setPosition(formatBarSpot(box, otherItems(target), { w: window.innerWidth, h: window.innerHeight }, bar.current?.offsetWidth || 230))
    }
    place()
    window.addEventListener('scroll', place, { passive: true })
    window.addEventListener('resize', place)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    observer?.observe(target)
    return () => {
      window.removeEventListener('scroll', place)
      window.removeEventListener('resize', place)
      observer?.disconnect()
    }
  }, [target])

  useEffect(() => {
    const update = () => setActive(Object.fromEntries(BUTTONS.filter((b) => b.state).map((b) => [b.command, formatState(b.state!)])))
    update()
    document.addEventListener('selectionchange', update)
    return () => document.removeEventListener('selectionchange', update)
  }, [])

  // Pressing a button never moves the focus out of the text (the selection stays).
  const keep = (event: MouseEvent) => event.preventDefault()

  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label="Text format"
      data-b-format-bar=""
      data-testid="canvas-format-bar"
      className="fixed z-[2147483000] flex items-center gap-0.5 rounded-md border border-neutral-300 bg-white p-1 text-neutral-800 shadow-lg"
      style={{ top: position?.top ?? -9999, left: position?.left ?? 0, height: BAR_HEIGHT, font: '500 13px/1 system-ui, sans-serif' }}
    >
      {BUTTONS.map(({ command, label, icon: Icon, state, key }) => (
        <button
          key={command}
          type="button"
          aria-label={label}
          title={key ? `${label} (${MAC ? '⌘' : 'Ctrl+'}${key})` : label}
          aria-keyshortcuts={key ? `${MAC ? 'Meta' : 'Control'}+${key}` : undefined}
          aria-pressed={state ? Boolean(active[command]) : undefined}
          onMouseDown={keep}
          onClick={() => (command === 'link' ? onLink() : onCommand(command))}
          className="grid size-8 place-items-center rounded hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-blue-600 aria-pressed:bg-blue-100 aria-pressed:text-blue-800"
        >
          <Icon className="size-4" aria-hidden />
        </button>
      ))}
    </div>
  )
}

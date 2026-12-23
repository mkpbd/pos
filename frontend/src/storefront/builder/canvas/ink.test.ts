import { afterEach, describe, expect, it } from 'vitest'
import { inkOf } from './ink'

const rect = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top }) as DOMRect
const proto = Range.prototype as unknown as { getBoundingClientRect?: () => DOMRect }
const original = proto.getBoundingClientRect

describe('inkOf (R1)', () => {
  afterEach(() => {
    proto.getBoundingClientRect = original
  })

  it('is the box around the words and links, clipped to the node — not the full-width block', () => {
    const el = document.createElement('div')
    el.innerHTML = '<h1>Fresh sweets</h1><p>  </p><a href="/shop">Order</a>'
    proto.getBoundingClientRect = () => rect(100, 4, 520, 44)
    el.querySelector('a')!.getBoundingClientRect = () => rect(100, 60, 226, 104)
    expect(inkOf(el, rect(100, 0, 900, 100))).toEqual({ x: 100, y: 4, w: 420, h: 96 })
  })

  it('is null when nothing is measurable (no words, nothing drawn, or no Range boxes)', () => {
    const empty = document.createElement('div')
    empty.innerHTML = '<div class="line"></div>'
    proto.getBoundingClientRect = () => rect(0, 0, 0, 0)
    expect(inkOf(empty, rect(100, 0, 900, 24))).toBeNull()
    proto.getBoundingClientRect = undefined
    const text = document.createElement('p')
    text.textContent = 'Words'
    expect(inkOf(text, rect(100, 0, 900, 24))).toBeNull()
  })
})

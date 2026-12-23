import { describe, expect, it } from 'vitest'
import { formatBarSpot } from './format-bar'

// R10: a text being edited under a heading, a button under it (viewport pixels, as on a 67 % canvas).
const view = { w: 915, h: 630 }
const text = { x: 114, y: 64, w: 760, h: 18 }
const words = { x: 114, y: 4, w: 420, h: 40 }
const button = { x: 114, y: 92, w: 126, h: 44 }

describe('formatBarSpot (R10)', () => {
  it('above on the left when that hides nothing', () => {
    expect(formatBarSpot(text, [], view, 230)).toEqual({ top: 16, left: 114 })
  })

  it('above on the right, beside the heading’s words, rather than over them', () => {
    expect(formatBarSpot(text, [words, button], view, 230)).toEqual({ top: 16, left: 644 })
  })

  it('below on the right when the words above fill the row and the button sits on the left below', () => {
    const wide = { x: 114, y: 4, w: 760, h: 40 }
    expect(formatBarSpot(text, [wide, button], view, 230)).toEqual({ top: 90, left: 644 })
  })

  it('below when there is no room above; kept on screen when neither fits', () => {
    expect(formatBarSpot({ ...text, y: 10 }, [button], view, 230)).toEqual({ top: 36, left: 114 })
    expect(formatBarSpot({ x: 114, y: 20, w: 760, h: 600 }, [], view, 230)).toEqual({ top: 586, left: 114 })
  })

  it('never off the right edge, even for a text narrower than the bar near it', () => {
    expect(formatBarSpot({ x: 800, y: 200, w: 100, h: 20 }, [], view, 230)).toEqual({ top: 152, left: 681 })
  })
})

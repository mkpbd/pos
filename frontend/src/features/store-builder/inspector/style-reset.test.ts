import type { Element, Section, Style } from '@/storefront/builder/types'
import { groupHasValues, hasStyle, resetGroup, resetStyle } from './style-reset'
import type { BuilderNode } from './types'

/* U3: taking style values away, of one group, one device or all. */

const element = (type: string, style: Record<string, Style>) => ({ id: 'e_x', type, props: {}, style }) as unknown as Element
const section = (style: Record<string, Style>, props: Record<string, unknown> = {}) => ({ id: 's_x', type: 'section', props: { layout: 'boxed', anchor: null, ...props }, style, columns: [] }) as unknown as Section
const video = { url: 'https://example.com/a.mp4' } as unknown as NonNullable<NonNullable<Style['background']>['video']>

describe('style-reset', () => {
  it('takes away one group, on one device only', () => {
    const node = element('button', { base: { color: '#111111', effects: { hover: { color: '#222222', transform: 'lift' }, pressed: { transform: 'down' } } }, mobile: { color: '#333333' } })
    expect(groupHasValues(node, 'button-colors', 'base')).toBe(true)
    expect(groupHasValues(node, 'button-colors', 'tablet')).toBe(false)
    // The movement on hover is another group's.
    expect(resetGroup(node, 'button-colors', 'base').style).toEqual({ base: { effects: { hover: { transform: 'lift' }, pressed: { transform: 'down' } } }, mobile: { color: '#333333' } })
    expect(resetGroup(node, 'pressed', 'base').style.base).toEqual({ color: '#111111', effects: { hover: { color: '#222222', transform: 'lift' } } })
    expect(resetGroup(node, 'button-colors', 'mobile').style).toEqual({ base: node.style.base })
  })

  it('keeps the background video when the background is reset, and the other way round', () => {
    const node = section({ base: { background: { type: 'color', color: '#fff000', video } } })
    expect(resetGroup(node, 'background', 'base').style).toEqual({ base: { background: { type: 'none', video } } })
    expect(resetGroup(node, 'background-video', 'base').style).toEqual({ base: { background: { type: 'color', color: '#fff000' } } })
    const only = section({ base: { background: { type: 'none', video } } })
    expect(groupHasValues(only, 'background', 'base')).toBe(false)
    expect(resetGroup(only, 'background-video', 'base').style).toEqual({})
  })

  it('counts "no background" on a phone as a value of its own', () => {
    const node = section({ base: { background: { type: 'color', color: '#fff000' } }, mobile: { background: { type: 'none' } } })
    expect(groupHasValues(node, 'background', 'mobile')).toBe(true)
    expect(resetGroup(node, 'background', 'mobile').style).toEqual({ base: node.style.base })
  })

  it('leaves a picture’s shadow alone when its effects are reset', () => {
    const shadow = [{ x: 0, y: 2, blur: 4, spread: 0, color: '#000000', inset: false }]
    const node = element('image', { base: { effects: { shadow, opacity: 0.5 } } })
    expect(resetGroup(node, 'effects', 'base').style).toEqual({ base: { effects: { shadow } } })
    expect(resetGroup(element('cta', { base: { effects: { shadow, opacity: 0.5 } } }), 'effects', 'base').style).toEqual({})
  })

  it('takes away everything, or one device’s values', () => {
    const node = section({ base: { color: '#111111' }, tablet: { color: '#222222' } }, { background_scroll: 'zoom' })
    expect(hasStyle(node)).toBe(true)
    expect(hasStyle(node, 'mobile')).toBe(false)
    expect(resetStyle(node, 'tablet').style).toEqual({ base: { color: '#111111' } })
    const plain = resetStyle(node)
    expect(plain.style).toEqual({})
    expect(plain.props).toEqual({ layout: 'boxed', anchor: null })
    expect(hasStyle(plain as BuilderNode)).toBe(false)
    expect(hasStyle(section({}, { background_scroll: 'zoom' }))).toBe(true)
  })
})
